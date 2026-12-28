import type { TokenArtwork } from '../shared/types';

export const DEMO_PARCEL_COUNT = 144;
const palettes = [
  { zone: 'Meadow', background: '#152c26', ink: '#a5e6b3', accent: '#f7e57b' },
  { zone: 'Ember', background: '#30201d', ink: '#ff9066', accent: '#f3dbb0' },
  { zone: 'Tide', background: '#142739', ink: '#97dce9', accent: '#cfbbf5' },
];
const glyphs = ['+', '/', '=', ':', '*', '~'];

export function demoParcel(id: number) {
  const palette = palettes[(id - 1) % palettes.length];
  const level = 1 + (Math.floor((id - 1) / palettes.length) % 4);
  return {
    id,
    name: `level ${level} at {${id % 12}, ${Math.floor((id - 1) / 12)}}`,
    level,
    ...palette,
    traits: [
      { name: 'Level', value: String(level) },
      { name: 'Zone', value: palette.zone },
    ],
  };
}

function cell(id: number, index: number) {
  const x = index % 32;
  const y = Math.floor(index / 32);
  return glyphs[(Math.floor(x / ((id % 5) + 2)) + Math.floor(y / 3) + id) % glyphs.length];
}

export function demoArtwork(id: number): TokenArtwork {
  const parcel = demoParcel(id);
  const cells = Array.from({ length: 1024 }, (_, index) => `<p>${cell(id, index)}</p>`).join('');
  return {
    id,
    name: `Demo parcel ${id}`,
    location: parcel.name,
    block: '0',
    owner: '0x0000000000000000000000000000000000000000',
    html: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 388 560"><foreignObject width="388" height="560"><div xmlns="http://www.w3.org/1999/xhtml"><style>
.r{box-sizing:border-box;width:388px;height:560px;padding:24px;display:grid;grid-template-columns:repeat(32,1fr);grid-template-rows:repeat(32,16px);background:${parcel.background};color:${parcel.ink}}
.r p{margin:0;display:flex;align-items:center;justify-content:center;font:14px monospace;animation:pulse 3s linear infinite}
.r p:nth-child(3n){animation-delay:-1s}@keyframes pulse{50%{color:${parcel.accent}}}
</style><div class="r">${cells}</div><script>
let tick=0;const cells=document.querySelectorAll('.r p');
setInterval(()=>{const index=(tick++*17+${id})%cells.length;cells[index].textContent=cells[index].textContent==='+'?'=':'+'},100);
document.querySelector('.r').addEventListener('pointerdown',event=>{if(event.target.tagName==='P')event.target.textContent='*'});
</script></div></foreignObject></svg>`,
  };
}

export function demoThumbnail(id: number) {
  const parcel = demoParcel(id);
  const cells = Array.from(
    { length: 1024 },
    (_, index) =>
      `<text x="${24 + (index % 32) * 10.625}" y="${37 + Math.floor(index / 32) * 16}">${cell(id, index)}</text>`,
  ).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 388 560"><rect width="388" height="560" fill="${parcel.background}"/><g fill="${parcel.ink}" font-family="monospace" font-size="14">${cells}</g></svg>`;
}

function sqlString(value: string) {
  return `'${value.replaceAll("'", "''")}'`;
}

export function demoSeedSql() {
  return Array.from({ length: DEMO_PARCEL_COUNT }, (_, index) => {
    const parcel = demoParcel(index + 1);
    const image = `demo/${parcel.id}.svg`;
    return `INSERT OR REPLACE INTO parcels(token_id,name,level,zone,version,traits_json,block_number,block_hash,manifest_key,image_key,large_image_key,updated_at) VALUES(${parcel.id},${sqlString(parcel.name)},${parcel.level},${sqlString(parcel.zone)},'demo',${sqlString(JSON.stringify(parcel.traits))},0,'demo','demo',${sqlString(image)},${sqlString(image)},0);`;
  }).join('\n');
}
