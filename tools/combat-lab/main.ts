import { createApp } from 'vue';
import App from './App.vue';
import './styles.css';

import TrackDemo from './TrackDemo.vue';

createApp(location.search.includes('track') ? TrackDemo : App).mount('#combat-lab-app');
