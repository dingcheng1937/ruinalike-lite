<script setup lang="ts">
import { STATIONS, type MeleeYard } from "../../engine/melee-yard";
defineProps<{ state: ReturnType<MeleeYard["snapshot"]> }>();
</script>

<template>
  <aside class="yard" data-testid="yard">
    <section class="station">
      <header>
        演武场　<b>0{{ state.index + 1 }}</b> / 0{{ STATIONS.length }}
      </header>
      <strong>{{ state.name }}</strong>
      <p>{{ state.hint }}</p>
      <div v-if="!state.index" class="distances">
        <span v-for="d in state.distances" :key="d.name"
          >{{ d.name }}　{{ d.metres.toFixed(2) }} m</span
        >
      </div>
    </section>
    <section class="ledger" v-if="state.last">
      <header>
        上次出手　<b>命中 {{ state.last.hits.length }} 靶</b>
      </header>
      <p v-for="h in state.last.hits" :key="h.name">
        {{ h.name }} <b>−{{ h.damage }}</b>
      </p>
      <p v-for="(o, i) in state.last.contacts" :key="i">
        {{ o.name }}
        <em v-if="o.metres !== undefined">{{ o.metres.toFixed(2) }} m</em>
        <em v-else-if="o.damage">−{{ o.damage }}</em>
      </p>
      <footer>
        体力 −{{ state.last.stamina }}　耐久 −{{ state.last.wear }}
      </footer>
    </section>
    <section class="keys">
      <p>
        <kbd>1</kbd> 短斧 · 3 靶　<kbd>2</kbd> 钢管 · 2 靶　<kbd>3</kbd> 匕首 ·
        1 靶
      </p>
      <p><b>┃ 靶位</b>　<em>━ 障碍</em>　┄ 暂不可出手</p>
      <kbd>Z X</kbd> 切区　<kbd>R</kbd> 靶位复位　<kbd>T</kbd> 全部复位
    </section>
  </aside>
</template>

<style scoped>
.yard {
  position: absolute;
  inset: 0;
  pointer-events: none;
  font: 500 clamp(11px, 1vw, 15px) / 1.6 system-ui;
  font-variant-numeric: tabular-nums;
  color: #e3eded;
  text-shadow: 0 1px 3px black;
}
section {
  position: absolute;
  padding: 0.75em 1em;
  background: linear-gradient(105deg, #071318ed, #071318a8);
  border-left: 3px solid #eab967;
}
.station {
  left: 2%;
  top: 4%;
}
header {
  font-weight: 650;
  letter-spacing: 0.14em;
  color: #b8cbcd;
}
strong {
  font-size: 1.65em;
  letter-spacing: 0.15em;
  color: #fff3db;
}
p {
  margin: 0.2em 0;
}
.distances {
  display: grid;
  margin-top: 0.4em;
  color: #a6ecdc;
}
.ledger {
  right: 2%;
  top: 4%;
  min-width: 13em;
}
.ledger p {
  display: flex;
  justify-content: space-between;
}
footer {
  margin-top: 0.5em;
  border-top: 1px solid #95adae55;
  padding-top: 0.5em;
}
.keys {
  left: 2%;
  bottom: 5%;
  border: 0;
}
.keys p {
  margin: 0 0 0.4em;
}
kbd {
  font-weight: 700;
  background: #34434a;
  border: 1px solid #829295;
  padding: 0 0.24em;
}
b {
  color: #ffda75;
}
em {
  font-style: normal;
  color: #ff9050;
}
</style>
