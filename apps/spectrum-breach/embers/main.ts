import {createApp} from 'vue';
import Embers from './Embers.vue';
import '../styles.css';
const host=document.getElementById('app')!;
host.id='spectrum-breach-app';
createApp(Embers).mount(host);
