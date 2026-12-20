// node tools/solo.mjs [destination.html] from the project root.
// Separate offline edition. The normal host and phone entry points stay unchanged.
import { build } from 'vite';
import { readFileSync, writeFileSync } from 'node:fs';

const bundle = await build({
  configFile: false, define: { __DEV_LAN_HOSTS__: '[]' },
  plugins: [{
    name: 'single-screen', enforce: 'pre',
    transform(src,id) {
      if (!id.endsWith('/src/host/main.ts')) return;
      const start = src.indexOf('const driveParam =');
      const end = src.indexOf('// Debug toggle',start);
      if(start<0 || end<start) throw Error('Host startup changed');
      return (src.slice(0,start) + `
        const chooser = document.querySelector('#solo select');
        for (const [i,t] of TRACKS.entries()) chooser.add(new Option(t.name, String(i)));
        chooser.value = String(TRACKS.length-1);
        const route = document.querySelector('#route');
        function preview(){
          const pts = TRACKS[+chooser.value].points;
          const xs=pts.map(p=>p[0]), zs=pts.map(p=>p[1]);
          const x=Math.min(...xs), z=Math.min(...zs);
          route.setAttribute('viewBox',[x-32,z-32,Math.max(...xs)-x+64,Math.max(...zs)-z+64].join(' '));
          route.querySelector('path').setAttribute('d','M'+pts.map(p=>p[0]+','+p[1]).join(' L')+' Z');
          document.querySelector('#number').textContent='COURSE 0'+(+chooser.value+1)+' / 0'+TRACKS.length+'';
        }
        preview();
        chooser.onchange=preview;
        document.querySelector('#solo button').onclick=()=>{
          audio.unlock();
          selectTrack(TRACKS[+chooser.value]);
          seriesHost.mode='single';
          players.slots.join({kind:'keyboard',scheme:0}, 'Player 1', 2);
          players.addKeyboardInput(0);
          document.getElementById('solo').remove();
          startDriving();
        };
      ` + src.slice(end)).replace('openRoom().then(showRoom);','')
      .replace('function backToLobby() {','function backToLobby() { location.reload(); return;')
      .replace("const param = new URLSearchParams(location.search).get('track');","const param = '8';");
    }
  }],
  build:{write:false, target:'es2022', assetsInlineLimit:10000000,
    rollupOptions:{input:'src/host/main.ts',output:{codeSplitting:false}}},
});
const js=bundle.output.find(o=>o.isEntry).code;
const css=bundle.output.filter(o=>o.fileName.endsWith('.css')).map(o=>o.source).join('\n');
const html=readFileSync('host/index.html','utf8').replace('Tilt Kart – Host','Tilt Kart • Solo')
  .replace(/<script type="module".*?<\/script>/,()=>`
<style>${css}
#solo{position:fixed;inset:0;z-index:9999;background:radial-gradient(ellipse at 72% 20%,#49216a,transparent 65%),#0d1029;display:grid;place-items:center;color:#fbf6ff;font:600 clamp(14px,2.4vmin,24px)/1.5 system-ui;overflow:auto}
#solo section{width:min(88vw,990px);padding:5vmin 0}
#solo article{display:flex;align-items:center;justify-content:space-between;gap:4vw}
#solo h1{margin:0;font:italic 1000 clamp(46px,10vw,136px)/1 system-ui;letter-spacing:-.085em;text-shadow:0 .05em #cd327d}
#solo b{color:#67fbe2;letter-spacing:.22em;font-size:.72em}
#solo svg{width:36%;height:45vh;filter:drop-shadow(0 0 10px #ee3d8a)}
#solo select,#solo button{display:block;font:inherit;padding:.6em 1em;border-radius:.6em;width:100%;margin-top:1em;cursor:pointer}
#solo select{background:#222344;color:white;border:1px solid #8181a7}
#solo button{background:#ffe264;color:#171230;border:0;font-weight:900}
#solo button:hover{background:#6afae3}
#solo footer{margin-top:5vh;border-top:1px solid #ffffff55;padding-top:3vh;color:#d4c9e9;font-size:.85em;line-height:2}
#solo strong{color:#ffe264}
</style>
<div id="solo"><section><article><div><b>ARCADE &nbsp; / &nbsp; SOLO</b>
<h1>Tilt Kart</h1><select aria-label="Course"></select><button>Start race &nbsp; ›</button></div>
<svg id="route" aria-label="Course map"><path fill="none" stroke="#ffdaec" stroke-width="12" stroke-linejoin="round"/></svg></article>
<b id="number"></b>
<footer><strong>W S</strong> Gas / brake &nbsp; · &nbsp; <strong>A D</strong> Steer &nbsp; · &nbsp; <strong>Space</strong> Drift &nbsp; · &nbsp; <strong>E</strong> Item &nbsp; · &nbsp; <strong>R</strong> Trick &nbsp; · &nbsp; <strong>M</strong> Mute &nbsp; · &nbsp; <strong>Esc</strong> Courses</footer>
</section></div>
<script type="module">${js.replace(/<\/script/gi,'<\\/script')}</script>`);
writeFileSync(process.argv[2] ?? 'Tilt-Kart-Solo.html',html);
