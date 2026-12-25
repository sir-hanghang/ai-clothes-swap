// Original fashion illustration. Both SVGs are self-contained for offline use.
const portrait = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000" viewBox="0 0 400 500">
<rect width="400" height="500" fill="#f4dfcf"/><circle cx="200" cy="211" r="180" fill="#ffeeda"/>
<path fill="#302336" d="M144 88Q136 15 200 14T256 91L270 170H130Z"/>
<path fill="#ae6147" d="M182 103h36v37l63 19q14 3 19 40l29 208-24 5-42-173H137L95 412l-24-5 29-208q5-37 19-40l63-19Z"/>
<path fill="#873e37" d="M182 110h36v21l-36 8Z"/>
<path fill="#cb8060" d="M160 70Q194 65 212 39Q220 64 240 66L235 100Q200 155 165 100Z"/>
<path stroke="#362432" fill="none" stroke-width="3" stroke-linecap="round" d="M174 77l12-2m28 0 12 2m-49 7 7 1m32 0 7-1"/>
<path fill="#93383e" d="M189 105q11 3 22 0-11 13-22 0"/><path stroke="#ffe098" stroke-width="5" d="M157 90v18m86-18v18"/>
<path fill="#344662" d="M142 343H258Q290 395 288 500H112Q110 395 142 343"/><path stroke="#738098" stroke-width="3" d="M200 370v130"/>
<path fill="#b54637" d="M172 144Q200 177 228 144L284 161L299 222L267 233L258 212L246 292L267 360Q200 375 133 360L154 292L142 212L133 233L101 222L116 161Z"/>
<path fill="#892f32" d="M142 212l26 90-26 32 12-42Zm116 0-19 112 18 2-11-34Z"/>
</svg>`;
// Width 60%, top 28%: (80,140) in portrait coordinates.
const stripes = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="480" viewBox="0 0 240 240">
<defs><pattern id="rib" width="240" height="24" patternUnits="userSpaceOnUse"><rect width="240" height="24" fill="#fff9ea"/><rect width="240" height="11" fill="#164765"/></pattern></defs>
<path fill="url(#rib)" stroke="#164765" stroke-width="2" d="M90 2Q120 36 150 2L207 18Q219 22 238 97L191 113L183 82L194 229Q120 245 46 229L57 82L49 113L2 97Q21 22 33 18Z"/>
<path stroke="#17354e" fill="none" stroke-width="8" d="M88 5Q120 42 152 5M5 94l44 15m142 0 44-15M47 226q73 16 146 0"/>
<path fill="#142341" opacity=".18" d="M57 77l12 126-20 18Zm126 0-18 137 27 5Z"/></svg>`;

async function raster(svg: string): Promise<HTMLImageElement> {
  // An <img>, not createImageBitmap: Safari cannot rasterize an SVG source
  // there, and drawImage accepts the element on every browser.
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  return image;
}
export const overlayArt = () => Promise.all([raster(portrait), raster(stripes)]);
