// Build a separate offline run from a gate save exported by the production walkthrough.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const [base,file]=process.argv.slice(2);
const snapshot=JSON.parse(fs.readFileSync(file,'utf8'));
const {data}=snapshot;
assert.equal(snapshot.gameId,'rpd_last_roll');
assert.equal(data.currentLocation,'gate');
assert.ok(!data.flags.event.office_cleared);
const grid=data.moduleState['grid-case'];
const battle=data.moduleState['depth-combat'];
assert.ok(!battle.encounters.enc_office_guard);
data.flags.event.scarcity_trial=true;
data.flags.status.hp=45;
snapshot.statusSummary='体力 45/100';
battle.ammo={pistol:{mag:8,reserve:2},shotgun:{mag:0,reserve:0}};
grid.placed=[
  {uid:'trial_a',id:'sls_pistol',rotation:0,x:0,y:0},
  {uid:'trial_b',id:'sls_pistol',rotation:0,x:2,y:0}
];
grid.tray=[];
for(const id of Object.keys(grid.syncedExploreCounts)){
  delete data.inventory[id];
  grid.syncedExploreCounts[id]=0;
}
const html=fs.readFileSync(path.join(base,'offline.html'),'utf8');
assert.ok(html.includes(':saves:v'));
const scoped=html.replaceAll(':saves:v',':outer-trial:v');
const encoded=Buffer.from(JSON.stringify(snapshot)).toString('base64');
const start=`<script>
localStorage.setItem('ruinalike-lite:rpd_last_roll:outer-trial:v2:slot-1',new TextDecoder().decode(Uint8Array.from(atob('${encoded}'),c=>c.charCodeAt(0))));
function openTrial(){
  const button=document.querySelector('[data-testid="btn-open-load"]');
  if(!button)return requestAnimationFrame(openTrial);
  button.click();
  requestAnimationFrame(()=>document.querySelector('[data-testid="load-slot-slot-1"]')?.click());
}
requestAnimationFrame(openTrial);
</script>`;
fs.writeFileSync(path.join(base,'gate.html'),scoped.replace('</head>',()=>start+'</head>'));

