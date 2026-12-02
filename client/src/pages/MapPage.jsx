import {useEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {MapPin,Navigation,RefreshCw,Search,ArrowRight} from 'lucide-react';
import {api} from '../services/api.js';
import '@vietmap/vietmap-gl-js/dist/vietmap-gl.css';
import './map-page.css';

const DEFAULT_CENTER = [106.7,16.2];
const TILE_KEY = (import.meta.env.VITE_VIETMAP_TILE_KEY || '').trim();
const VIETMAP_STYLE = TILE_KEY ? `https://maps.vietmap.vn/maps/styles/tm/style.json?apikey=${encodeURIComponent(TILE_KEY)}` : null;
const TILE_ERROR_TEXT = 'Không tải được bản đồ VIETMAP. Kiểm tra Tilemap Key, quyền truy cập và kết nối mạng. Bản đồ sẽ không tự chuyển sang nhà cung cấp khác.';
const PLACES = [
 {name:'Hà Nội',center:[105.8542,21.0285],zoom:11,description:'Thủ đô ngàn năm văn hiến'},
 {name:'Hà Giang',center:[104.9836,22.8233],zoom:10,description:'Những cung đường vùng cao'},
 {name:'Sa Pa',center:[103.8442,22.3364],zoom:11,description:'Núi rừng và ruộng bậc thang'},
 {name:'Ninh Bình',center:[105.9745,20.2539],zoom:11,description:'Tràng An và non nước'},
 {name:'Huế',center:[107.5909,16.4637],zoom:11,description:'Di sản cố đô'},
 {name:'Đà Nẵng',center:[108.2022,16.0544],zoom:11,description:'Biển và những cây cầu'},
 {name:'Hội An',center:[108.327,15.88],zoom:12,description:'Phố cổ bên sông Hoài'},
 {name:'Đà Lạt',center:[108.4419,11.9404],zoom:11,description:'Thành phố ngàn hoa'},
 {name:'Nha Trang',center:[109.1967,12.2388],zoom:11,description:'Biển xanh và đảo đẹp'},
 {name:'TP. Hồ Chí Minh',center:[106.7,10.8231],zoom:11,description:'Thành phố năng động'},
 {name:'Cần Thơ',center:[105.7469,10.0452],zoom:11,description:'Miền Tây sông nước'},
 {name:'Phú Quốc',center:[103.984,10.2899],zoom:10,description:'Đảo ngọc phương Nam'},
];
const normalizePlace = value => String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/Đ/g,'D').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const placeAliases = {
 'TP. Hồ Chí Minh':['ho chi minh','tp hcm','tphcm','sai gon','saigon','hcm'],
 'Hà Nội':['ha noi','hanoi'],
 'Huế':['hue','thua thien hue'],
 'Sa Pa':['sa pa','sapa'],
 'Đà Lạt':['da lat','dalat'],
 'Phú Quốc':['phu quoc'],
};
function matchingPlace(locationName,placeName){
 const location=normalizePlace(locationName);
 if(!location)return false;
 const aliases=[placeName,...(placeAliases[placeName]||[])].map(normalizePlace);
 return aliases.some(alias=>location===alias||location.startsWith(alias+' ')||location.endsWith(' '+alias)||location.includes(' '+alias+' '));
}
function getCoords(post){
 const lat=Number(post?.location?.lat),lng=Number(post?.location?.lng);
 return Number.isFinite(lat)&&Number.isFinite(lng)&&post?.location?.lat!=null&&post?.location?.lng!=null&&Math.abs(lat)<=90&&Math.abs(lng)<=180?[lng,lat]:null;
}
export default function MapPage({revision=0}){
 const el=useRef(null),mapRef=useRef(null),markersRef=useRef([]);
 const [status,setStatus]=useState(''),[posts,setPosts]=useState([]);
 const [search,setSearch]=useState(''),[selected,setSelected]=useState(''),[loadingPosts,setLoadingPosts]=useState(true),[postsFailed,setPostsFailed]=useState(false);
 const [tileDetails,setTileDetails]=useState('');
 const [mapReady,setMapReady]=useState(false);
 useEffect(()=>{
  const controller = new AbortController();
  async function loadPosts() {
    const collected = new Map();
    let cursor;
    do {
      const {data} = await api.get('/posts', {
        params: {limit: 50, cursor}, signal: controller.signal
      });
      for (const post of data.data) {
        if (post?._id) collected.set(post._id, post);
      }
      cursor = data.nextCursor;
    } while (cursor && !controller.signal.aborted);
    if (!controller.signal.aborted) {setPosts([...collected.values()]);setLoadingPosts(false);setPostsFailed(false);}
  }
  setLoadingPosts(true);
  loadPosts().catch(() => {
    if (!controller.signal.aborted) {setPostsFailed(true);setLoadingPosts(false);setStatus('Chưa tải được bài đăng. Vui lòng thử lại.');}
  });
  return () => controller.abort();
 },[revision]);
 useEffect(()=>{
  if(!el.current)return;
  if(!VIETMAP_STYLE){setStatus('Chưa có Tilemap Key. Hãy thêm VITE_VIETMAP_TILE_KEY vào client/.env.local rồi khởi động lại Vite.');return;}
  let cancelled=false;
  let map;
  import('@vietmap/vietmap-gl-js/dist/vietmap-gl').then(({default:vietmapgl})=>{
   if(cancelled||!el.current)return;
   map=new vietmapgl.Map({
    container:el.current,
    style:VIETMAP_STYLE,
    center:DEFAULT_CENTER,zoom:5.1,minZoom:3,maxZoom:19,
    attributionControl:true
   });
   map.addControl(new vietmapgl.NavigationControl({showCompass:true}),'top-right');
   map.on('error', e => {
    const message = e.error?.message || String(e.error || 'Lỗi không xác định');
    // Do not log URLs containing API keys to the browser console.
    const safeMessage = message.replace(/([?&]apikey=)[^&\s]+/gi, '$1[hidden]');
    console.warn('VIETMAP:', safeMessage);
    if (/Unable to parse the tile|Failed to load|HTTP status|403|401|423|429|502|503|Unexpected token|JSON/i.test(message)) {
      setTileDetails(safeMessage);
      setStatus(TILE_ERROR_TEXT);
    }
   });
   mapRef.current=map;
   setMapReady(true);
  }).catch(()=>setStatus('Không thể khởi tạo VietMapGL. Hãy chạy npm install trong thư mục client.'));
  return ()=>{cancelled=true;markersRef.current.forEach(m=>m.remove());markersRef.current=[];map?.remove();mapRef.current=null;};
 },[]);
 useEffect(()=>{
  let cancelled=false;
  import('@vietmap/vietmap-gl-js/dist/vietmap-gl').then(({default:vietmapgl})=>{
   if(cancelled||!mapRef.current)return;
   markersRef.current.forEach(m=>m.remove());markersRef.current=[];
   posts.forEach(post=>{
    const coords=getCoords(post);if(!coords)return;
    const node=document.createElement('button');node.type='button';node.className='wanderly-map-marker';node.title=post.title||post.location?.name||'Nhật ký du lịch';node.setAttribute('aria-label',node.title);node.textContent='📍';
    const popup=document.createElement('div');popup.className='wanderly-map-popup';
    const title=document.createElement('strong');title.textContent=post.title||post.location?.name||'Nhật ký du lịch';popup.append(title);
    if(post.location?.name){const place=document.createElement('p');place.textContent=post.location.name;popup.append(place);}
    const link=document.createElement('a');link.href='/?view=post&id='+encodeURIComponent(post._id);link.textContent='Xem bài viết';popup.append(link);
    const marker=new vietmapgl.Marker({element:node}).setLngLat(coords).setPopup(new vietmapgl.Popup({offset:18}).setDOMContent(popup)).addTo(mapRef.current);
    markersRef.current.push(marker);
   });
  });
  return ()=>{cancelled=true;};
 },[posts,mapReady]);
 const counts=PLACES.map(place=>({...place,count:posts.filter(post=>matchingPlace(post.location?.name,place.name)).length}));
 const otherPlaces=[];
 for(const post of posts){
  const name=post.location?.name;
  if(!name||PLACES.some(place=>matchingPlace(name,place.name)))continue;
  const key=normalizePlace(name);
  if(!key)continue;
  let place=otherPlaces.find(item=>item.key===key);
  if(!place){place={key,name,center:getCoords(post),zoom:11,count:0,description:'Địa điểm từ nhật ký'};otherPlaces.push(place);}
  place.count++;
  if(!place.center)place.center=getCoords(post);
 }
 const availablePlaces=[...counts,...otherPlaces].filter(place=>normalizePlace(place.name).includes(normalizePlace(search)));
 function goToPlace(place){
  setSelected(place.name);
  if(place.center)mapRef.current?.flyTo({center:place.center,zoom:place.zoom||11,essential:true});
 }
 return <section className="wanderly-map-page">
  <div className="wanderly-map-heading"><h1>Khám phá Việt Nam</h1><p>Khám phá địa điểm trên bản đồ VIETMAP và mở nhật ký được gắn vị trí.</p></div>
  {status&&<div className="wanderly-map-alert" role="status">{status}{tileDetails&&<details><summary>Chi tiết lỗi tile (đã ẩn API key)</summary><code style={{overflowWrap:'anywhere'}}>{tileDetails}</code></details>}</div>}
  <div className="wanderly-map-layout">
   <div className="wanderly-map-canvas" ref={el} aria-label="Bản đồ VIETMAP" />
   <aside className="wanderly-map-places" aria-label="Tìm điểm đến">
    <h2>Bản đồ hành trình</h2><p>Khám phá Việt Nam từ đất liền đến biển đảo.</p>
    <label htmlFor="wanderly-place-search">Tìm điểm đến</label>
    <div className="wanderly-place-search"><Search size={18}/><input id="wanderly-place-search" type="search" placeholder="Ví dụ: Hội An, Hà Giang..." value={search} onChange={event=>setSearch(event.target.value)}/></div>
    <button type="button" className="wanderly-map-all" onClick={()=>{setSelected('');mapRef.current?.flyTo({center:DEFAULT_CENTER,zoom:5.1,essential:true});}}><Navigation size={17}/> Toàn Việt Nam</button>
    <div className="wanderly-map-place-list">
     {availablePlaces.map(place=><button type="button" key={place.name} className={'wanderly-map-place'+(selected===place.name?' is-selected':'')} onClick={()=>goToPlace(place)}>
      <span className="wanderly-place-pin"><MapPin size={17}/></span><span className="wanderly-place-info"><strong>{place.name}</strong><small>{place.description} · {loadingPosts?'Đang tải':postsFailed?'Chưa có dữ liệu':`${place.count} bài viết`}</small></span><ArrowRight size={17}/>
     </button>)}
     {!availablePlaces.length&&<div className="wanderly-map-empty">Không tìm thấy địa điểm. Hãy thử từ khóa khác.</div>}
    </div>
    <p className="wanderly-map-count-note">Số bài viết được tính từ dữ liệu bài đăng đã tải; bài chưa gắn tên địa điểm có thể không được tính.</p>
   </aside>
  </div>
  <div className="wanderly-map-footer"><span><MapPin size={15}/> {posts.filter(post=>getCoords(post)).length} nhật ký có tọa độ trong dữ liệu đã tải</span><Link to="/">Xem nhật ký <RefreshCw size={14}/></Link></div>
 </section>;
}
