import './style.css';
import { App } from './app';

// atlas ikon musí být načtený dřív, než se kreslí výchozí předměty
const atlas = new Image();
atlas.id = 'atlas-img';
atlas.src = 'peter-icons.png';
atlas.hidden = true;
document.body.append(atlas);
atlas.decode().finally(() => {
  (window as any).petr = new App(document.getElementById('app')!);
});
