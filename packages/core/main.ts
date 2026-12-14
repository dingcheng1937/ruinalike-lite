import { createPinia } from 'pinia';
import { createApp } from 'vue';
import App from './App.vue';
import './styles/base.css';
import 'virtual:active-theme';

const app = createApp(App);
app.use(createPinia());
app.mount('#app');
