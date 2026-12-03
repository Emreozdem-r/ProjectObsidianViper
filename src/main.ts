import { Game } from './engine/Game';

const container = document.getElementById('app')!;
const game = new Game(container);
// Expose for debugging in the browser console.
(window as unknown as { game: Game }).game = game;
