'use strict';

const { CardGame } = require('./cards');
const { QuestionGame } = require('./questions');
const { ThisOrThatGame } = require('./thisorthat');

const GAMES = {
  cards: CardGame,
  questions: QuestionGame,
  thisorthat: ThisOrThatGame,
};

const GAME_NAMES = Object.keys(GAMES);

function createGame(name, players, rng) {
  const Game = GAMES[name];
  return Game ? new Game(players, rng) : null;
}

module.exports = { createGame, GAME_NAMES };
