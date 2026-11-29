import {useEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {MapPin,Navigation,RefreshCw} from 'lucide-react';
import {api} from '../services/api.js';
import '@vietmap/vietmap-gl-js/dist/vietmap-gl.css';
import './map-page.css';

const TILE_KEY = import.meta.env.VITE_VIETMAP_TILE_KEY;
const DEFAULT_CENTER = [106.7,16.2];
const FALLBACK_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const VIETMAP_STYLE = TILE_KEY ? `https://maps.vietmap.vn/maps/styles/tm/style.json?apikey=${encodeURIComponent(TILE_KEY)}` : null;
const TILE_ERROR_TEXT = 'VIETMAP không tải được tile bằng VietMapGL. Đã chuyển sang bản đồ dự phòng OpenFreeMap; kiểm tra Network để biết mã HTTP và quyền Tilemap.';
const QUICK_PLACES = [
  {name:'Hà Nội',center:[105.8542,21.0285],zoom:11},
  {name:'Đà Nẵng',center:[108.2022,16.0544],zoom:11},
  {name:'Hội An',center:[108.327,15.88],zoom:12},
  {name:'TP. Hồ Chí Minh',center:[106.7,10.8231],zoom:11},
];
function getPosts(data){return Array.isArray(data)?data:(data?.items||data?.posts||data?.data?.items||[]);}
function getCoords(post){
 const lat=Number(post?.location?.lat),lng=Number(post?.location?.lng);
 return Number.isFinite(lat)&&Number.isFinite(lng)&&post?.location?.lat!=null&&post?.location?.lng!=null&&Math.abs(lat)<=90&&Math.abs(lng)<=180?[lng,lat]:null;
}
export default function MapPage({revision=0}){
 const el=useRef(null),mapRef=useRef(null),markersRef=useRef([]);
 const [status,setStatus]=useState(''),[posts,setPosts]=useState([]);
 const [tileDetails,setTileDetails]=useState('');
 useEffect(()=>{
  let cancelled=false;
  api.get('/posts?limit=100').then(({data})=>{if(!cancelled)setPosts(getPosts(data).filter(getCoords));}).catch(()=>{if(!cancelled)setStatus('Chưa tải được bài đăng từ máy chủ. Bản đồ nền vẫn có thể sử dụng.');});
  return ()=>{cancelled=true;};
 },[revision]);
 useEffect(()=>{
  if(!el.current)return;
  let cancelled=false;
  let map;
  let usingFallback = false;
  let tileParseErrors = 0;
  import('@vietmap/vietmap-gl-js/dist/vietmap-gl').then(({default:vietmapgl})=>{
   if(cancelled||!el.current)return;
   map=new vietmapgl.Map({
    container:el.current,
    style:VIETMAP_STYLE || FALLBACK_STYLE,
    center:DEFAULT_CENTER,zoom:5.1,minZoom:3,maxZoom:19,
    attributionControl:true
   });
   map.addControl(new vietmapgl.NavigationControl({showCompass:true}),'top-right');
   map.on('error', e => {
    const message = e.error?.message || String(e.error || 'Lỗi không xác định');
    // Do not log URLs containing API keys to the browser console.
    const safeMessage = message.replace(/([?&]apikey=)[^&\s]+/gi, '$1[hidden]');
    if (usingFallback) {
      console.warn('OpenFreeMap:', safeMessage);
      return;
    }
    console.warn('VIETMAP:', safeMessage);
    if (/Unable to parse the tile|Failed to load|HTTP status|403|401|423|429|Unexpected token|JSON/i.test(message)) {
      tileParseErrors += 1;
      setTileDetails(safeMessage);
      if (tileParseErrors >= 2) {
        usingFallback = true;
        setStatus(TILE_ERROR_TEXT);
        map.setStyle(FALLBACK_STYLE);
      }
    }
   });
   mapRef.current=map;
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
 },[posts]);
 return <section className="wanderly-map-page">
  <div className="wanderly-map-heading"><span className="wanderly-map-eyebrow"><MapPin size={15}/> WANDERLY · BẢN ĐỒ DU LỊCH</span><h1>Khám phá Việt Nam</h1><p>Khám phá điểm đến trên bản đồ VIETMAP và mở nhật ký được gắn vị trí.</p></div>
  <div className="wanderly-map-quick"><button type="button" onClick={()=>mapRef.current?.flyTo({center:DEFAULT_CENTER,zoom:5.1})}><Navigation size={15}/> Toàn Việt Nam</button>{QUICK_PLACES.map(p=><button key={p.name} type="button" onClick={()=>mapRef.current?.flyTo({center:p.center,zoom:p.zoom})}>{p.name}</button>)}</div>
  {!TILE_KEY?<div className="wanderly-map-alert">Chưa cấu hình VIETMAP Tilemap API Key. Đang dùng bản đồ dự phòng OpenFreeMap. Thêm <code>VITE_VIETMAP_TILE_KEY</code> vào <code>client/.env.local</code> rồi khởi động lại Vite để thử VIETMAP.</div>:null}
  {status&&<div className="wanderly-map-alert" role="status">{status}{tileDetails&&<details><summary>Chi tiết lỗi tile (đã ẩn API key)</summary><code style={{overflowWrap:'anywhere'}}>{tileDetails}</code></details>}</div>}
  <div className="wanderly-map-canvas" ref={el} aria-label="Bản đồ VIETMAP" />
  <div className="wanderly-map-footer"><span><MapPin size={15}/> {posts.length} nhật ký có tọa độ trong dữ liệu đã tải</span><Link to="/">Xem nhật ký <RefreshCw size={14}/></Link></div>
  <p className="wanderly-map-disclaimer">Tên địa danh và đường ranh giới phụ thuộc dữ liệu VIETMAP. Hãy kiểm tra trực tiếp Hoàng Sa, Trường Sa ở mức thu phóng phù hợp trước khi sử dụng bản đồ để trình bày lãnh thổ.</p>
 </section>;
}
