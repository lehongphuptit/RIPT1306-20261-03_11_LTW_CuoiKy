import CommentAvatar from './CommentAvatar.jsx';
import { useEffect, useId, useRef, useState } from 'react';
import { MapPin, Search, SlidersHorizontal } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../services/api.js';
import { profileUrl } from './common.jsx';

const featuredPlaces = ['Hà Giang', 'Hà Nội', 'Sa Pa', 'Ninh Bình', 'Huế', 'Đà Nẵng', 'Hội An', 'Đà Lạt', 'TP. Hồ Chí Minh', 'Phú Quốc', 'Hoàng Sa', 'Trường Sa'];
const fold = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replaceAll('đ','d');

function collectTags(existing, words) {
  const tags = new Set(existing);
  for (const word of words) {
    const tag = word.trim().replace(/^#/, '').normalize('NFC').toLowerCase();
    if (/^[\p{L}\p{N}_]{1,60}$/u.test(tag)) tags.add(tag);
  }
  return [...tags].slice(0, 12);
}

export default function WanderlySearch({ query, account, inline = false }) {
  const fieldId = useId();
  const navigate = useNavigate();
  const [urlParams] = useSearchParams();
  const [place, setPlace] = useState(() => urlParams.get("place") || "");
  const [advanced, setAdvanced] = useState(false);
  const [tags, setTags] = useState(() => (urlParams.get("tags") || "").split(",").filter(Boolean));
  const [tagDraft, setTagDraft] = useState("");
  const [minCost, setMinCost] = useState(urlParams.get("minCost") || "");
  const [maxCost, setMaxCost] = useState(urlParams.get("maxCost") || "");
  const [sort, setSort] = useState(urlParams.get("sort") || "newest");
  const root = useRef(null);
  const trigger = useRef(null);
  const input = useRef(null);
  const key = 'wanderly-search-history:' + (account || 'guest');
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(query);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState(() => {
    try {
      const data = JSON.parse(localStorage.getItem(key));
      return Array.isArray(data) ? data.filter(item => typeof item === 'string').slice(0, 7) : [];
    } catch { return []; }
  });
  const term = draft.trim();

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }
  function updateHistory(items) {
    setHistory(items);
    try { localStorage.setItem(key, JSON.stringify(items)); } catch { /* Storage can be disabled. */ }
  }
  function addTag(value) {
    setTags(current => collectTags(current, [value]));
    setTagDraft('');
  }
  function changeTagDraft(value) {
    const parts = value.split(/\s+/u);
    setTagDraft(parts.pop());
    if (parts.length) setTags(current => collectTags(current, parts));
  }
  function submit(value) {
    const text = value.trim();
    if (text) updateHistory([text, ...history.filter(item => item !== text)].slice(0, 7));
    close();
    const next = new URLSearchParams();
    if (text) next.set('q', text);
    if (place.trim() && !text.startsWith('@')) next.set('place', place.trim());
    const selectedTags = collectTags(tags, [tagDraft]);
    setTags(selectedTags);
    setTagDraft('');
    if (selectedTags.length) next.set('tags', selectedTags.join(','));
    if (minCost !== '') next.set('minCost', minCost);
    if (maxCost !== '') next.set('maxCost', maxCost);
    if (sort !== 'newest') next.set('sort', sort);
    navigate('/' + (next.size ? '?' + next.toString() : ''));

  }
  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    const outside = event => {
      if (!root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [open]);
  useEffect(() => {
    if (!open || !term) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get('/search/suggestions', { params: { q: term }, signal: controller.signal });
        if (!controller.signal.aborted) setResult({ term, ...data });
      } catch {
        if (!controller.signal.aborted) setResult({ term, failed: true });
      }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [open, term]);
  const suggestions = result?.term === term ? result : null;
  const places = term && !/^[@#]/.test(term) ? [...new Set([
    ...(suggestions?.places || []), ...featuredPlaces.filter(name => fold(name).includes(fold(term)))
  ])].slice(0, 4) : [];
  function suggestion(value, Icon) {
    return <button type="button" className="wanderly-search-suggestion" key={value} onClick={() => submit(value)}>
      <Icon/><span>{value}</span>
    </button>;
  }
  const fields = (<div className="wanderly-advanced-fields">
        <div className="wanderly-filter-group">
          <label htmlFor={fieldId + '-place'}>Địa danh, địa điểm</label>
          <input id={fieldId + '-place'} value={place} maxLength={120}
            onChange={event => setPlace(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                submit(term);
              }
            }}/>
        </div>
        <div className="wanderly-filter-group"><label htmlFor={fieldId + '-tags'}>Hashtag</label>
        <input id={fieldId + '-tags'} value={tagDraft}
          onChange={event => {
            if (event.nativeEvent.isComposing) setTagDraft(event.target.value);
            else changeTagDraft(event.target.value);
          }}
          onCompositionEnd={event => changeTagDraft(event.currentTarget.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              addTag(tagDraft);
            }
          }}/>
        {tags.length > 0 && <div className="wanderly-selected-tags">{tags.map(tag => <button type="button" key={tag} onClick={() => setTags(v => v.filter(t => t !== tag))}>#{tag} ×</button>)}</div>}</div>
        <div className="wanderly-filter-group" role="group" aria-labelledby={fieldId + '-cost'}><span className="filter-label" id={fieldId + '-cost'}>Khoảng chi phí chuyến đi (VNĐ)</span><div className="wanderly-price-row"><input type="number" min="0" aria-label="Chi phí từ" placeholder="Từ" value={minCost} onChange={e => setMinCost(e.target.value)}/><span>—</span><input type="number" min="0" aria-label="Chi phí đến" placeholder="Đến" value={maxCost} onChange={e => setMaxCost(e.target.value)}/></div>
        <div className="wanderly-price-presets">{[['Dưới 1 triệu','',1000000],['1–3 triệu',1000000,3000000],['3–5 triệu',3000000,5000000],['Trên 5 triệu',5000000,'']].map(([label,min,max]) => <button type="button" key={label} onClick={() => {setMinCost(String(min));setMaxCost(String(max));}}>{label}</button>)}</div></div>
        <div className="wanderly-filter-group"><label htmlFor={fieldId + '-sort'}>Sắp xếp theo</label><select id={fieldId + '-sort'} value={sort} onChange={e => setSort(e.target.value)}><option value="newest">Mới nhất</option><option value="likes">Nhiều lượt thích nhất</option><option value="price_asc">Chi phí thấp đến cao</option><option value="price_desc">Chi phí cao đến thấp</option></select></div>
        <div className="wanderly-advanced-actions"><button type="button" onClick={() => {setPlace('');setTags([]);setTagDraft('');setMinCost('');setMaxCost('');setSort('newest');}}>Xóa bộ lọc</button><button type="button" onClick={() => submit(term)}>Áp dụng bộ lọc</button></div>
      </div>);
  if (inline) {
    const placeAsKeyword = !query && !draft && Boolean(urlParams.get('place'));
    return <section className="wanderly-results-heading">
      <div className="results-search-row">
        <form role="search" className="results-keyword" onSubmit={event => { event.preventDefault(); submit(term); }}>
          <button type="submit" aria-label="Tìm kiếm"><Search size={18}/></button>
          <input type="search" aria-label="Từ khóa tìm kiếm" placeholder="Tìm kiếm"
            value={placeAsKeyword ? place : draft} maxLength={placeAsKeyword ? 120 : 80}
            onChange={event => {
              if (placeAsKeyword) setPlace('');
              setDraft(event.target.value);
            }}/>
        </form>
        <button type="button" className="results-filter-toggle" aria-expanded={advanced}
          onClick={() => setAdvanced(value => !value)}><SlidersHorizontal size={17}/> Bộ lọc</button>
      </div>
      {advanced && fields}
    </section>;
  }
  return <div className="wanderly-search-wrap" ref={root} onKeyDown={event => {
    if (open && event.key === 'Escape') close();
  }}>
    <button type="button" className="wanderly-search-pill" ref={trigger} aria-label="Tìm kiếm trên Wanderly"
      aria-expanded={open} aria-controls="wanderly-search-panel" onClick={() => { setDraft(query); setOpen(!open); }}>
      <Search/><span>Tìm kiếm trên Wanderly</span>
    </button>
    {open && <section className="wanderly-search-panel" id="wanderly-search-panel" aria-label="Tìm kiếm trên Wanderly">
      <form role="search" className="wanderly-search-form" onSubmit={event => { event.preventDefault(); submit(term); }}>
        <Search/><input ref={input} type="search" autoComplete="off" maxLength={80} aria-label="Tìm người dùng, địa điểm hoặc hashtag"
          placeholder="Tìm người dùng, địa điểm, hashtag..." value={draft} onChange={event => setDraft(event.target.value)}/>
        <button className="wanderly-search-submit">Tìm kiếm</button>
      </form>
      <button type="button" className="wanderly-advanced-toggle" onClick={() => setAdvanced(v => !v)} aria-expanded={advanced}><SlidersHorizontal/> Bộ lọc nâng cao <span>{advanced ? 'Thu gọn −' : 'Mở rộng +'}</span></button>
      {advanced && fields}
      {!term ? <>
        <div className="wanderly-search-section-head"><strong>Tìm kiếm gần đây</strong>
          {history.length > 0 && <button onClick={() => updateHistory([])}>Xóa tất cả</button>}</div>
        {history.map(item => <div className="wanderly-search-item" key={item}>
          <button onClick={() => submit(item)}><Search/>{item}</button>
          <button className="wanderly-search-remove" aria-label={'Xóa lịch sử ' + item} onClick={() => updateHistory(history.filter(v => v !== item))}>×</button>
        </div>)}
        {!history.length && <p className="wanderly-search-empty">Chưa có tìm kiếm gần đây.</p>}
        <div className="wanderly-search-section-head"><strong>Khám phá</strong></div>
        {suggestion('Hà Giang', MapPin)}{suggestion('#hoian', Search)}
      </> : <>
        <div className="wanderly-search-section-head"><strong>Gợi ý tìm kiếm</strong></div>
        {suggestions?.users?.map(user => <button className="wanderly-search-suggestion" key={user._id} onClick={() => {
          updateHistory(['@' + user.username, ...history.filter(v => v !== '@' + user.username)].slice(0, 7));
          close(); navigate(profileUrl(user._id));
        }}><CommentAvatar className="avatar" author={user}/><span><strong>{user.displayName}</strong><small>@{user.username}</small></span></button>)}
        {places.map(place => suggestion(place, MapPin))}
        {suggestions?.tags?.map(tag => <div className="wanderly-search-tag-suggestion" key={tag}><button type="button" onClick={() => submit('#' + tag)}>#{tag}</button><button type="button" onClick={() => {addTag(tag);setAdvanced(true);}}>+ Lọc</button></div>)}
        <p className="wanderly-search-empty" role="status">{!suggestions ? 'Đang tìm gợi ý…' : suggestions.failed ? 'Chưa tải được gợi ý. Nhấn Enter để tìm kiếm.' : 'Nhấn Enter để xem kết quả tìm kiếm.'}</p>
      </>}
    </section>}
  </div>;
}
