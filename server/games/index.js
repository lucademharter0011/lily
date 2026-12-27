'use strict';

const { CardGame } = require('./cards');
const { QuestionGame } = require('./questions');
const { ThisOrThatGame } = require('./thisorthat');
const { WhoAmIGame } = require('./whoami');
const { DiceGame } = require('./dice');
const { ChessGame } = require('./chess');
const { MillGame } = require('./mill');

const GAMES = {
  cards: CardGame,
  questions: QuestionGame,
  thisorthat: ThisOrThatGame,
  whoami: WhoAmIGame,
  dice: DiceGame,
  chess: ChessGame,
  mill: MillGame,
};

const GAME_NAMES = Object.keys(GAMES);

function createGame(name, players, rng) {
  const Game = GAMES[name];
  return Game ? new Game(players, rng) : null;
}

module.exports = { createGame, GAME_NAMES };
