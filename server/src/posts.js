import { Router } from "express";
import { z } from "zod";
import {
  Post,
  User,
  Follow,
  Like,
  Comment, CommentReport, removeCommentThread,
  Report, Appeal,
  Notification,
  transaction,
  normalize,
} from "./models.js";
import {
  fail,
  parse,
  member,
  oid,
  same,
  getPost,
  own,
  notify,
  visibleFilter,
  publicFields,
  pagination,
  page,
} from "./core.js";
import { postUpload, uploadImages, enqueue, imageLinks, sendImage, protectExisting } from "./media.js";
import { publicationImages } from "./drafts.js";
export const posts = Router();
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (v) =>
      !isNaN(Date.parse(v)) &&
      new Date(v).toISOString().slice(0, 10) === v &&
      v <=
        new Date().toLocaleDateString("en-CA", {
          timeZone: "Asia/Ho_Chi_Minh",
        }),
    "Ngày đi không hợp lệ hoặc ở tương lai",
  );
const location = z
  .object({
    name: z.string().trim().min(1).max(120),
    placeId: z.string().max(200).optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  })
  .refine(
    (v) => (v.lat === undefined) === (v.lng === undefined),
    "Cần cả lat và lng",
  );
const body = z.object({
  title: z.string().trim().min(5).max(120),
  content: z.string().trim().min(1).max(5000),
  location,
  tripDate: date,
  cost: z.coerce.number().finite().min(0).max(999999999999),
  visibility: z.enum(["public", "followers", "private"]),
});
const createBody = body.extend({ visibility: body.shape.visibility.default("public") });
const updateBody = body.partial();
function input(req, partial = false) {
  const raw = { ...req.body };
  for (const key of ["location", "keepImageIds"])
    if (typeof raw[key] === "string") {
      try {
        raw[key] = JSON.parse(raw[key]);
      } catch {
        fail(400, "Dữ liệu gửi lên sai định dạng.", key === "keepImageIds" ? "images" : key);
      }
    }
  const values = parse(partial ? updateBody : createBody, raw);
  if (values.location)
    values.location.nameKey = normalize(values.location.name);
  if (values.content !== undefined)
    values.hashtags = [
      ...new Set(
        (values.content.match(/#[\p{L}\p{N}_]+/gu) || []).map((t) =>
          t.slice(1).toLowerCase(),
        ),
      ),
    ];
  return {
    values,
    keep:
      raw.keepImageIds === undefined
        ? undefined
        : parse(z.object({images:z.array(z.string()).max(6)}), {images:raw.keepImageIds}).images,
  };
}
async function decorate(list, u) {
  const ids = list.map((p) => p._id);
  const locked = await User.find({ locked: true }).distinct("_id");
  const [likes, comments, mine] = await Promise.all([
    Like.aggregate([
      { $match: { post: { $in: ids } } },
      { $group: { _id: "$post", count: { $sum: 1 } } },
    ]),
    Comment.aggregate([
      { $match: { post: { $in: ids }, author: { $nin: locked } } },
      { $group: { _id: "$post", count: { $sum: 1 } } },
    ]),
    u ? Like.find({ post: { $in: ids }, user: u._id }) : [],
  ]);
  return list.map((p) => ({
    ...p.toObject({transform: (_doc, value) => { delete value.savedBy; return value; }}),
    images:imageLinks(p.images,"/posts/"+p._id+"/image"),
    saved: !!u && (p.savedBy || []).some(id => same(id,u._id)),
    likeCount: likes.find((l) => same(l._id, p._id))?.count || 0,
    commentCount: comments.find((l) => same(l._id, p._id))?.count || 0,
    liked: mine.some((l) => same(l.post, p._id)),
  }));
}
async function rankedPosts(filter, sort, limit, cursor) {
  const direction = sort === "price_asc" ? 1 : -1;
  const pipeline = [{ $match: Post.find(filter).cast(Post) }];
  if (sort === "likes") {
    pipeline.push({ $lookup: {
      from: Like.collection.name, localField: "_id", foreignField: "post",
      pipeline: [{ $count: "count" }], as: "likes"
    } }, { $set: { rank: { $ifNull: [{ $first: "$likes.count" }, 0] } } });
  } else {
    pipeline.push({ $set: { rank: { $ifNull: ["$cost", 0] } } });
  }
  if (cursor) {
    let boundary;
    try {
      boundary = JSON.parse(Buffer.from(cursor, "base64url").toString());
      if (boundary.sort !== sort || !Number.isFinite(boundary.rank)) throw Error();
      oid(boundary.id);
    } catch {
      fail(400, "Cursor không hợp lệ");
    }
    const id = Post.schema.path("_id").cast(boundary.id);
    pipeline.push({ $match: { $or: [
      { rank: { [direction === 1 ? "$gt" : "$lt"]: boundary.rank } },
      { rank: boundary.rank, _id: { $lt: id } }
    ] } });
  }
  pipeline.push({ $sort: { rank: direction, _id: -1 } }, { $limit: limit + 1 },
    { $project: { rank: 1 } });
  const ranked = await Post.aggregate(pipeline);
  const rows = ranked.slice(0, limit);
  const docs = await Post.find({ $and: [filter, { _id: { $in: rows.map(row => row._id) } }] })
    .select("+savedBy").populate("author", publicFields);
  const byId = new Map(docs.map(doc => [String(doc._id), doc]));
  const last = rows.at(-1);
  return {
    items: rows.map(row => byId.get(String(row._id))).filter(Boolean),
    nextCursor: ranked.length > limit ? Buffer.from(JSON.stringify({
      sort, rank: last.rank, id: last._id
    })).toString("base64url") : null
  };
}
async function list(req, res, feed = false) {
  const sort = parse(z.enum(["newest", "likes", "price_asc", "price_desc"]), req.query.sort ?? "newest");
  const { limit, filter } = pagination(sort === "newest" ? req : { query: { limit: req.query.limit } });
  const filters = [await visibleFilter(req.user), filter];
  if (req.path === "/saved") filters.push({savedBy:req.user._id});
  if (req.query.author) filters.push({ author: oid(req.query.author) });
  if (feed) {
    const followed = await Follow.find({ follower: req.user._id }).distinct(
      "following",
    );
    filters.push({ author: { $in: [req.user._id, ...followed] } });
  }
  const q = String(req.query.q || "")
    .trim()
    .slice(0, 120);
  if (q) {
    const literal = normalize(q).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filters.push(
      q.startsWith("#")
        ? { hashtags: q.slice(1).toLowerCase() }
        : { "location.nameKey": { $regex: literal } },
    );
  }
  const place = String(req.query.place || "").trim().slice(0, 120);
  if (place) {
    const literal = normalize(place).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filters.push({ "location.nameKey": { $regex: literal } });
  }
  if (req.query.tags) {
    const tags = parse(z.string().max(750), req.query.tags).split(",")
      .map(tag => tag.trim().toLowerCase()).filter(Boolean);
    if (tags.length) filters.push({ hashtags: { [req.query.tagMode === "any" ? "$in" : "$all"]: tags } });
  }
  const cost = z.coerce.number().finite().min(0).max(999999999999);
  const range = {};
  if (req.query.minCost) range.$gte = parse(cost, req.query.minCost);
  if (req.query.maxCost) range.$lte = parse(cost, req.query.maxCost);
  if (range.$gte > range.$lte) fail(400, "Chi phí tối đa phải bằng hoặc lớn hơn chi phí tối thiểu.");
  if (Object.keys(range).length) filters.push({ cost: range });
  if (sort !== "newest") {
    const { items, nextCursor } = await rankedPosts({ $and: filters }, sort, limit, req.query.cursor);
    return res.json({ data: await decorate(items, req.user), nextCursor });
  }
  const items = await Post.find({ $and: filters }).select("+savedBy")
    .populate("author", publicFields)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1);
  res.json(page(await decorate(items, req.user), limit));
}
posts.get("/posts", (req, res) => list(req, res));
posts.get("/search/suggestions", async (req, res) => {
  const term = String(req.query.q || "").trim().slice(0, 80);
  const text = term.replace(/^[@#]/, "");
  if (!text) return res.json({ users: [], places: [], tags: [] });
  const escape = value => value.replace(/[.*+?^$\{}()|[\]\\]/g, "\\$&");
  const name = new RegExp(escape(normalize(text)));
  const tag = new RegExp(escape(text.toLowerCase()));
  const visible = await visibleFilter(req.user);
  const [users, locations, hashtags] = await Promise.all([
    term.startsWith("#") ? [] : User.find({ role: "member", locked: false, searchKey: name })
      .select(publicFields).sort({ username: 1 }).limit(4).lean(),
    Post.aggregate([
      { $match: { $and: [visible, { "location.nameKey": name }] } },
      { $group: { _id: "$location.nameKey", name: { $min: "$location.name" } } },
      { $sort: { _id: 1 } }, { $limit: 4 }
    ]),
    Post.aggregate([
      { $match: { $and: [visible, { hashtags: tag }] } },
      { $unwind: "$hashtags" }, { $match: { hashtags: tag } },
      { $group: { _id: "$hashtags" } }, { $sort: { _id: 1 } }, { $limit: 3 }
    ])
  ]);
  res.json({ users, places: locations.map(item => item.name), tags: hashtags.map(item => item._id) });
});
posts.get("/saved", member, (req,res)=>list(req,res));
posts.get("/feed", member, (req, res) => list(req, res, true));
posts.post("/posts/:id/appeal",member,async(req,res)=>{
  const {reason,cycle}=parse(z.object({reason:z.string().trim().min(1).max(1500),cycle:z.string().max(64)}),req.body);
  await transaction(async session=>{
    const p=await getPost(req.params.id,req.user,session,true);
    own(p,req.user);
    if(p.status!=="hidden" || cycle!==(p.moderationCycle || String(p._id)))
      fail(409,"Trạng thái bài viết đã thay đổi. Hãy tải lại trang.");
    if(await Appeal.exists({post:p._id,cycle}).session(session))
      fail(409,"Bạn đã gửi khiếu nại cho lần ẩn bài này.");
    await Appeal.create([{post:p._id,author:req.user._id,reason,cycle}],{session});
  });
  res.status(201).json({status:"pending"});
});
posts.get("/posts/:id/image", async(req,res)=>{
  const post=await getPost(req.params.id,req.user);
  await sendImage(post.images,req,res);
});
posts.get("/posts/:id", async (req, res) => {
  const p = await getPost(req.params.id, req.user);
  const saved = req.user && await Post.exists({_id:p._id, savedBy:req.user._id});
  const appeal=p.status==="hidden" && same(p.author,req.user?._id)
    ? await Appeal.findOne({post:p._id,cycle:p.moderationCycle || String(p._id)}).select("status reason").lean()
    : null;
  await p.populate("author", publicFields);
  res.json({ post: { ...(await decorate([p], req.user))[0], appeal, saved: !!saved } });
});
posts.post("/posts", member, postUpload, async (req, res) => {
  const { values } = input(req);
  const images = await uploadImages(req.files,true);
  try {
    let p;
    await transaction(async session => {
      const attached = await publicationImages(req, "new", images, session);
      [p] = await Post.create([{ ...values, images: attached, author: req.user._id }], { session });
    });
    res.status(201).json({ post: {...p.toObject(),images:imageLinks(p.images,"/posts/"+p._id+"/image")} });
  } catch (e) {
    await enqueue(images);
    throw e;
  }
});
posts.patch("/posts/:id", member, postUpload, async (req, res) => {
  const original=await getPost(req.params.id, req.user);
  own(original,req.user);
  const { values, keep } = input(req, true);
  if ((values.visibility || original.visibility) !== "public") {
    await protectExisting(Post,original._id,original.images.filter(i=>!keep || keep.includes(i.publicId)));
  }
  const newImages = await uploadImages(req.files,true);
  let updated;
  try {
    await transaction(async (session) => {
      const p = await getPost(req.params.id, req.user, session, true);
      own(p, req.user);
      const retained =
        keep === undefined
          ? p.images
          : p.images.filter((i) => keep.includes(i.publicId));
      if (keep && retained.length !== new Set(keep).size)
        fail(400, "Ảnh giữ lại không thuộc bài", "images");
      const attached = await publicationImages(req, p._id.toString(), newImages, session);
      if (retained.length + attached.length > 6) fail(400, "Tối đa 6 ảnh", "images");
      await enqueue(
        p.images.filter(
          (i) => !retained.some((r) => r.publicId === i.publicId),
        ),
        session,
      );
      Object.assign(p, values);
      p.images = [...retained, ...attached];
      await p.save({ session });
      updated = p;
    });
  } catch (e) {
    await enqueue(newImages);
    throw e;
  }
  res.json({ post: {...updated.toObject(),images:imageLinks(updated.images,"/posts/"+updated._id+"/image")} });
});
posts.delete("/posts/:id", member, async (req, res) => {
  await transaction(async (session) => {
    const p = await getPost(req.params.id, req.user, session, true);
    own(p, req.user);
    await enqueue(p.images, session);
    for (const model of [Like, Comment, Notification, Report, CommentReport, Appeal])
      await model.deleteMany({ post: p._id }).session(session);
    await p.deleteOne({ session });
  });
  res.status(204).end();
});
posts.put("/posts/:id/like", member, async (req, res) => {
  await transaction(async (session) => {
    const p = await getPost(req.params.id, req.user, session, true);
    await Like.updateOne(
      { post: p._id, user: req.user._id },
      { $setOnInsert: { post: p._id, user: req.user._id } },
      { upsert: true, session },
    );
    await notify(p.author, req.user._id, "like", p._id, null, session);
  });
  res.json({ liked: true });
});
posts.delete("/posts/:id/like", member, async (req, res) => {
  await transaction(async (session) => {
    const p = await getPost(req.params.id, req.user, session, true);
    await Like.deleteOne({ post: p._id, user: req.user._id }).session(session);
    await Notification.deleteMany({
      post: p._id,
      actor: req.user._id,
      type: "like",
    }).session(session);
  });
  res.json({ liked: false });
});
for (const [method, operator] of [["put", "$addToSet"], ["delete", "$pull"]]) {
  posts[method]("/posts/:id/save",member,async(req,res)=>{
    await transaction(async session=>{
      const post=await getPost(req.params.id,req.user,session,true);
      await Post.updateOne({_id:post._id},{[operator]:{savedBy:req.user._id}},{session});
    });
    res.json({saved:method==="put"});
  });
  posts[method]("/comments/:id/like",member,async(req,res)=>{
    let count;
    await transaction(async session=>{
      const c=await Comment.findById(oid(req.params.id)).session(session);
      if(!c||await User.exists({_id:c.author,locked:true}).session(session))fail(404,"Không tìm thấy bình luận");
      await getPost(String(c.post),req.user,session,true);
      const updated=await Comment.findByIdAndUpdate(c._id,{[operator]:{likedBy:req.user._id}},{session,new:true}).select("+likedBy");
      count=updated.likedBy.length;
    });
    res.json({liked:method==="put",likeCount:count});
  });
}
posts.get("/posts/:id/comments", async (req, res) => {
  const p = await getPost(req.params.id, req.user);
  const { limit, filter } = pagination(req);
  const locked = await User.find({ locked: true }).distinct("_id");
  const items = await Comment.find({
    $and: [{ post: p._id, author: { $nin: locked } }, filter],
  }).select("+likedBy")
    .populate("author", publicFields)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1);
  res.json(page(items.map(c=>{const value=c.toObject();delete value.likedBy;return {...value, likeCount:(c.likedBy||[]).length,liked:!!req.user&&(c.likedBy||[]).some(id=>same(id,req.user._id))};}), limit));
});
posts.post("/posts/:id/comments", member, async (req, res) => {
  const b = parse(
    z.object({
      content: z.string().trim().min(1).max(1000),
      parentId: z.string().optional(),
    }),
    req.body,
  );
  let result;
  await transaction(async (session) => {
    const p = await getPost(req.params.id, req.user, session, true);
    let parent = null;
    if (b.parentId) {
      const c = await Comment.findOne({
        _id: oid(b.parentId),
        post: p._id,
      }).session(session);
      if (!c) fail(400, "Bình luận gốc không tồn tại");
      parent = c.parent || c._id;
    }
    [result] = await Comment.create(
      [{ post: p._id, author: req.user._id, parent, content: b.content }],
      { session },
    );
    await notify(p.author, req.user._id, "comment", p._id, result._id, session);
  });
  res.status(201).json({ comment: result });
});
posts.patch("/comments/:id", member, async (req,res) => {
  const {content}=parse(z.object({content:z.string().trim().min(1).max(1000)}),req.body);
  await transaction(async session=>{
    const c=await Comment.findById(oid(req.params.id)).session(session);
    if(!c) fail(404,"Không tìm thấy bình luận");
    await getPost(String(c.post),req.user,session,true);
    if(!same(c.author,req.user._id)) fail(403,"Chỉ tác giả mới được sửa bình luận");
    c.content=content;
    await c.save({session});
  });
  res.json({content});
});
posts.post("/comments/:id/reports",member,async(req,res)=>{
  const {reason}=parse(z.object({reason:z.enum(["spam","offensive","false_info","other"])}),req.body);
  await transaction(async session=>{
    const c=await Comment.findById(oid(req.params.id)).session(session);
    if(!c) fail(404,"Không tìm thấy bình luận");
    await getPost(String(c.post),req.user,session,true);
    if(same(c.author,req.user._id)) fail(400,"Không thể báo cáo bình luận của chính mình");
    await CommentReport.create([{post:c.post,comment:c._id,originalContent:c.content,reporter:req.user._id,reason}],{session});
  });
  res.status(201).json({message:"Đã gửi báo cáo"});
});
posts.delete("/comments/:id", member, async (req, res) => {
  await transaction(async (session) => {
    const c = await Comment.findById(oid(req.params.id)).session(session);
    if (!c) fail(404, "Không tìm thấy bình luận");
    const p = await getPost(String(c.post), req.user, session, true);
    if (!same(c.author, req.user._id) && !same(p.author, req.user._id))
      fail(403, "Không có quyền xóa bình luận");
    await removeCommentThread(c._id, session);
  });
  res.status(204).end();
});
posts.post("/posts/:id/reports", member, async (req, res) => {
  const b = parse(
    z.object({
      reason: z.enum(["spam", "offensive", "false_info", "other"]),
      note: z.string().trim().max(500).default(""),
    }),
    req.body,
  );
  if (b.reason === "other" && !b.note) fail(400, "Vui lòng nhập lý do báo cáo.");
  await transaction(async (session) => {
    const p = await getPost(req.params.id, req.user, session, true);
    if (same(p.author, req.user._id))
      fail(400, "Không báo cáo bài của chính mình");
    await Report.create([{ ...b, post: p._id, reporter: req.user._id }], {
      session,
    });
  });
  res.status(201).json({ message: "Đã gửi báo cáo" });
});
