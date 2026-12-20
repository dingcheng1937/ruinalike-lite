import { createApp } from 'vue';
import App from './App.vue';
import './styles.css';

import TrackDemo from './TrackDemo.vue';

import DuelDemo from './DuelDemo.vue';

createApp(
  location.pathname === '/hud-sandbox'
    ? TrackDemo
    : location.search === '?duel'
      ? DuelDemo
      : location.search.includes('track')
        ? TrackDemo
        : App,
).mount('#combat-lab-app');
