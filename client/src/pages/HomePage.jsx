import {useTheme} from '../context/ThemeContext.jsx';
import CommentAvatar from '../journal/CommentAvatar.jsx';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Link,NavLink,Navigate,Outlet,useLocation,useOutletContext,useSearchParams} from 'react-router-dom';
import {configureStore,createSlice} from '@reduxjs/toolkit';
import {Provider,useDispatch,useSelector} from 'react-redux';
import {Search,Compass,Bell,Plus,User,Bookmark,Shield,Calendar,ArrowRight,Hash,MapPin,SlidersHorizontal} from 'lucide-react';
import {useAuth} from '../context/AuthContext.jsx';
import {api} from '../services/api.js';
import {List,useResult,Action,profileUrl} from '../journal/common.jsx';
import Composer from '../journal/Composer.jsx';
import PostCard from '../journal/PostCard.jsx';
import {Profile,Notifications,Admin} from '../journal/Panels.jsx';
import WanderlySearch from '../journal/WanderlySearch.jsx';
import MapPage from './MapPage.jsx';
import '../journal/selected.css';

const alerts=createSlice({name:'notifications',initialState:{count:0},reducers:{received:(state,action)=>{state.count=action.payload;}}});
function OnePost({id,card,revision}){
 const result=useResult('/posts/'+encodeURIComponent(id),revision);
 return result.data?card(result.data.post):<p>{result.error||'Đang tải…'}</p>;
}
function Journal({user,logout}){
 const {pathname}=useLocation();
 const [params]=useSearchParams();
 const view=pathname==='/' ? params.get('view') || 'explore' : 'route';
 const q=params.get('q') || '';
 const [revision,setRevision]=useState(0),[alertsChanged,setAlertsChanged]=useState(false);
 const refresh=useCallback(()=>setRevision(n=>n+1),[]);
 const [queues,setQueues]=useState(null);
 const unread=useSelector(s=>s.count),dispatch=useDispatch();
 const {dark,changeTheme}=useTheme();
 const accountMenu = useRef(null);
 useEffect(()=>{
   function dismiss(event) {
     const menu=accountMenu.current;
     if(menu?.open && !menu.contains(event.target)) menu.open=false;
   }
   document.addEventListener('pointerdown',dismiss);
   document.addEventListener('focusin',dismiss);
   return ()=>{
     document.removeEventListener('pointerdown',dismiss);
     document.removeEventListener('focusin',dismiss);
   };
 },[]);
 const member=user?.role==='member';

 useEffect(()=>{
   if(!user)return;
   const abort=new AbortController();let pending=false,previousCount;
   async function poll(){if(pending)return;pending=true;try{const r=await api.get('/notifications/unread-count',{signal:abort.signal});
    if(!abort.signal.aborted){const count=r.data.count;setQueues(r.data.queues || null);dispatch(alerts.actions.received(count));if(previousCount!==undefined && previousCount!==count)setAlertsChanged(true);previousCount=count;}
   }catch{}finally{pending=false;}}
   function visiblePoll(){if(!document.hidden)poll();}
   visiblePoll();const timer=setInterval(visiblePoll,30000);
   document.addEventListener('visibilitychange',visiblePoll);
   window.addEventListener('focus',visiblePoll);
   return ()=>{abort.abort();clearInterval(timer);document.removeEventListener('visibilitychange',visiblePoll);window.removeEventListener('focus',visiblePoll);};
 },[user,revision,dispatch]);
 useEffect(()=>{if(q.startsWith('#'))window.scrollTo(0,0);},[q]);
 function card(post){return <PostCard key={post._id} post={post} user={user} refresh={refresh} onRemoved={view==="saved"?refresh:undefined}/>;}
 const protectedLink=v=>user?'/?view='+v:'/login';
 const avatar=<CommentAvatar className="avatar" author={user || {displayName: "Khách"}}/>;
 function nav(path,label,Icon,href,count=0) {
   const selected = view === path || (path === 'profile' && pathname === '/account') ||
     (path === 'notifications' && pathname === '/notifications');
   const content = <><i className="menu-icon"><Icon/>{count>0&&<b className="menu-count" aria-hidden="true">{count>99?'99+':count}</b>}</i><span>{label}</span></>;
   const name = count ? label+' ('+count+')' : label;
   // The journal tabs share a pathname and select their content through ?view=.
   const target = selected && pathname !== '/' ? pathname : href;
   return <NavLink end to={target} aria-label={name} aria-current={selected ? 'page' : false}
     className={({isActive}) => isActive && selected ? 'active' : ''}>{content}</NavLink>;
 }

 function theme(){return <button role="switch" type="button" aria-label="Chế độ tối" aria-checked={dark} className="mode-switch"
 onPointerDown={e=>{e.currentTarget.dataset.start=e.clientX;e.currentTarget.setPointerCapture(e.pointerId);}}
 onPointerUp={e=>{const b=e.currentTarget,dx=e.clientX-Number(b.dataset.start);if(Math.abs(dx)>7){changeTheme(dx>0);b.dataset.drag='1';setTimeout(()=>delete b.dataset.drag,0);}}}
 onClick={e=>{if(!e.currentTarget.dataset.drag||e.detail===0)changeTheme(!dark);}}><span>Chế độ tối</span><span className="mode-track"><span className="mode-thumb"/></span></button>;}
 return <div className={'wv2'+(dark?' dark':'')}><aside id="sidebar"><Link className="logo" to="/"><strong>Wanderly<span>.</span></strong></Link><div className="brand-note">NHẬT KÝ DU LỊCH</div><nav className="nav">
 {nav('explore','Khám phá',Compass,'/')}{nav('map','Bản đồ',MapPin,'/?view=map')}{nav('notifications','Thông báo',Bell,protectedLink('notifications'),unread)}
 {nav('create','Tạo bài viết',Plus,protectedLink('create'))}{nav('profile','Trang cá nhân',User,member?profileUrl(user._id):user?'/account':'/login')}{nav('saved','Đã lưu',Bookmark,protectedLink('saved'))}
 {user?.role==='admin'&&nav('admin','Quản trị',Shield,'/?view=admin',queues?queues.post+queues.comment+queues.appeals:0)}</nav><div className="sidebar-bottom">{theme()}<div className="account">{avatar}<span><strong>{user?.displayName||'Khách'}</strong>{user?<Action run={logout}>Đăng xuất</Action>:<Link to="/login">Đăng nhập</Link>}</span></div></div></aside>
 <div className="shell"><header id="topbar"><Link className="mobile-logo" to="/">Wanderly.</Link><span className="top-caption">Một chuyến đi, một câu chuyện.</span><div className="top-actions">
 <WanderlySearch key={view+q} query={q} account={user?._id}/>
 <details ref={accountMenu} className="account-menu"><summary aria-label="Tài khoản">{avatar}</summary><div>{theme()}{member&&<><Link to={profileUrl(user._id)}>Trang cá nhân</Link><Link to='/settings/password'>Đổi mật khẩu</Link></>}{user?<Action run={logout}>Đăng xuất</Action>:<Link to="/login">Đăng nhập</Link>}</div></details>
 {!user?<div className="guest-auth-links"><Link to="/login">Đăng nhập</Link><Link to="/register">Đăng ký</Link></div>:<Link className="primary" aria-label="Đăng bài" to={protectedLink('create')}><Plus/> Đăng bài</Link>}</div></header>
 <main id="main"><div className="layout"><section className="timeline"><Outlet context={{user,member,view,q,revision,refresh,card,protectedLink,queues,alertsChanged,setAlertsChanged}}/>
 </section><aside className="right-column"><div className="side-account">{avatar}<div><strong>{user?.displayName||'Khách ghé thăm'}</strong><small>Hôm nay bạn muốn đi đâu?</small></div></div><section className="side-panel"><div className="aside-title"><h3>Điểm đến được yêu thích</h3><Compass/></div>{['Hà Giang','Hội An','Ninh Bình'].map((n,i)=><Link className="place" key={n} to={'/?q='+encodeURIComponent(n)}><img src={['https://media.mia.vn/uploads/blog-du-lich/hanh-trinh-lang-thang-ha-giang-bang-xe-may-day-thu-vi-15-1668444071.jpg','/wanderly-1.0/hoian.webp','https://sodulich.ninhbinh.gov.vn/uploads/images/trang_an1.jpg'][i]} alt=""/><span><strong>{n}</strong><small>{['Những mùa mây ngang núi','Một chút bình yên phố cổ','Lạc giữa miền xanh'][i]}</small></span><ArrowRight/></Link>)}</section><section className="journal-note"><span>GÓC NHẬT KÝ</span><h3>Đi để thấy.<br/>Viết để nhớ.</h3><p>Những điều nhỏ bé hôm nay,<br/>là kỷ niệm đẹp của ngày mai.</p><Link to={protectedLink("create")}>Kể câu chuyện của bạn <ArrowRight/></Link></section></aside></div></main><footer>Wanderly · Đi để trải nghiệm, viết để nhớ.</footer></div></div>;
}
function SearchUserCard({person}) {
 return <Link className="wanderly-person-card" to={profileUrl(person._id)}>
  <CommentAvatar className="avatar" author={person}/>
  <span className="wanderly-person-details"><strong>{person.displayName || person.username}</strong><small>@{person.username}</small><em>Xem hồ sơ và những nhật ký công khai</em></span>
  <span className="wanderly-person-action">Xem hồ sơ <ArrowRight size={16}/></span>
 </Link>;
}
function SearchEmpty({kind,clearSearch}) {
 return <section className="wanderly-search-empty"><div className="wanderly-empty-icon">{kind==='users'?<User/>:<Search/>}</div><h2>Chưa tìm thấy {kind==='users'?'tài khoản':'bài viết'} phù hợp</h2><p>Thử từ khóa khác hoặc bỏ bớt hashtag, khoảng chi phí và điều kiện sắp xếp.</p><button onClick={clearSearch}>Xóa bộ lọc <ArrowRight size={16}/></button></section>;
}
export function JournalTimeline() {
 const {user,member,view,q,revision,refresh,card,protectedLink,queues,alertsChanged,setAlertsChanged}=useOutletContext();
 const [params,setParams]=useSearchParams();
 const id=params.get('id');
 const filters = new URLSearchParams();
 for (const key of ['q','tags','tagMode','minCost','maxCost','sort']) if (params.get(key)) filters.set(key, params.get(key));
 const searching = [...filters.keys()].length > 0;
 const clearSearch = () => setParams({});
 const tags = (params.get('tags') || '').split(',').filter(Boolean);
 const priceLabel = value => Number(value).toLocaleString('vi-VN') + ' ₫';
 const userSearch = q.trim().startsWith('@');
 const userTerm = q.trim().slice(1);
 const postFilters = new URLSearchParams(filters);
 if (userSearch) postFilters.delete('q');
 return <>
 {['explore','following','create'].includes(view)&&<>{!searching && <><div className="feed-tabs"><Link className={view==='explore'?'selected':''} to="/">Dành cho bạn</Link><Link className={view==='following'?'selected':''} to={protectedLink('following')}>Đang theo dõi</Link><span><Compass/></span></div>
 <div className="destination-strip"><Link className="destination add-diary" to={protectedLink('create')}><span><Plus/></span><small>Nhật ký mới</small></Link><div className="journey-heading"><span className="journey-heading-kicker">WANDERLY · NHẬT KÝ DU LỊCH</span><h2>Mỗi chuyến đi, một câu chuyện</h2><p>Lưu giữ những khoảnh khắc đẹp và chia sẻ hành trình của riêng bạn.</p></div></div>
 </>}
 {searching ? <>
  <section className="wanderly-results-heading">
   <div className="wanderly-results-eyebrow">KHÁM PHÁ · TÌM KIẾM</div>
   <div className="wanderly-result-title-row"><div><h1>{userSearch?'Tìm kiếm người dùng':'Kết quả tìm kiếm'}</h1><p>{q ? <>Kết quả cho <strong>“{q}”</strong></> : 'Khám phá những chuyến đi phù hợp với bộ lọc của bạn'}</p></div><span className="wanderly-result-mark">{userSearch?<User/>:<SlidersHorizontal/>}</span></div>
   <div className="wanderly-result-tabs"><span className="active">{userSearch?'Tài khoản':'Bài viết'}</span><span>{userSearch?'Hồ sơ Wanderly':'Nhật ký du lịch'}</span></div>
   <div className="wanderly-active-filters">{tags.map(t => <span key={t}>#{t}</span>)}{params.get('minCost') && <span>Từ {priceLabel(params.get('minCost'))}</span>}{params.get('maxCost') && <span>Đến {priceLabel(params.get('maxCost'))}</span>}{params.get('sort') && <span>{({likes:'Nhiều lượt thích',price_asc:'Giá tăng dần',price_desc:'Giá giảm dần'})[params.get('sort')] || 'Mới nhất'}</span>}<button onClick={clearSearch}>Xóa tìm kiếm ×</button></div>
  </section>
  {userSearch ? <section className="wanderly-search-results"><div className="wanderly-result-section-label"><User size={18}/> <h2>Tài khoản phù hợp</h2></div>{userTerm ? <List url={'/users?q='+encodeURIComponent(userTerm)} render={person=><SearchUserCard key={person._id} person={person}/>} empty={<SearchEmpty kind="users" clearSearch={clearSearch}/>} /> : <SearchEmpty kind="users" clearSearch={clearSearch}/>}</section> :
   <section className="wanderly-search-results"><div className="wanderly-result-section-label">{q.startsWith('#')?<Hash size={18}/>:<MapPin size={18}/>}<h2>{q.startsWith('#')?'Nhật ký theo hashtag':'Nhật ký phù hợp'}</h2></div><List auto url={(view==='following'?'/feed':'/posts')+'?'+filters.toString()} revision={revision} render={card} empty={<SearchEmpty kind="posts" clearSearch={clearSearch}/>} /></section>}
 </> : <><div className="feed-head"><h2>Những chuyến đi đáng nhớ</h2></div><div className="chips">{['','Hà Giang','Hội An','Ninh Bình'].map(n=><button key={n} className={'chip '+(q===n?'active':'')} onClick={()=>setParams({...view==='following'?{view}:{},...n?{q:n}:{}})}>{n||'Tất cả'}</button>)}</div>{view==='following'&&!member?<Link to="/login">Đăng nhập để xem bảng tin.</Link>:<List auto url={(view==='following'?'/feed':'/posts')+'?'+filters.toString()} revision={revision} render={card} empty="Chưa có nhật ký để hiển thị."/>}</>}
 </>}
 {view==='map'&&<MapPage revision={revision}/>}
 {view==='create'&&(member?<Composer user={user} initiallyOpen onCancel={()=>setParams({})} onPosted={()=>{refresh();setParams({});}}/>:<Link to="/login">Đăng nhập để đăng bài.</Link>)}
 {view==='post'&&id&&<OnePost id={id} card={card} revision={revision}/>}
 {view==='profile'&&id&&<><Profile id={id} user={user} refresh={refresh} revision={revision}/><List auto url={'/posts?author='+encodeURIComponent(id)} render={card} revision={revision}/></>}
 {view==='saved'&&member&&<><h1>Nhật ký đã lưu</h1><List auto url="/saved" revision={revision} render={card} empty="Chưa có nhật ký đã lưu."/></>}
 {view==='notifications'&&user&&<>{alertsChanged&&<button onClick={()=>{setAlertsChanged(false);refresh();}}>Cập nhật danh sách thông báo</button>}<Notifications revision={revision} refresh={refresh}/></>}
 {((!user&&['saved','notifications','admin'].includes(view))||(user&&view==='admin'&&user.role!=='admin'))&&<p>Bạn cần tài khoản phù hợp để xem trang này. <Link to="/login">Đăng nhập</Link></p>}
 {view==='admin'&&user?.role==='admin'&&<Admin queues={queues} user={user} refresh={refresh} revision={revision}/>}
 </>;
}

export default function HomePage(){
 const {user,loading,logout}=useAuth();
 const store=useMemo(()=>configureStore({reducer:alerts.reducer}),[user?._id]);
 if(loading)return <p>Đang kiểm tra phiên…</p>;
 return <Provider store={store}><Journal key={user?._id||'guest'} user={user} logout={logout}/></Provider>;
}
