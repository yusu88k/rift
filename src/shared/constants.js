// Shared simulation constants. Units are meters and seconds everywhere.
// This module is imported by the browser client AND the Node server, so it
// must stay free of DOM / three.js dependencies.

export const TICK_RATE = 60;            // server simulation + bot think-step rate
export const SNAPSHOT_RATE = 30;        // server -> client state broadcasts per second
export const INTERP_DELAY = 0.1;        // seconds remote players are rendered behind
export const MAX_REWIND = 0.4;          // lag compensation window (seconds)
export const MAX_CMD_DT = 0.05;         // a single input command never simulates more than this

export const PLAYER = Object.freeze({
  halfWidth: 0.34,
  height: 1.8,
  crouchHeight: 1.15,
  eyeHeight: 1.62,
  crouchEyeHeight: 1.0,
  maxHealth: 100,
  regenDelay: 4.5,       // seconds without damage before regen
  regenRate: 22,         // hp per second
  respawnTime: 2.6,
  spawnProtection: 1.6,
});

export const MOVE = Object.freeze({
  gravity: 22,
  jumpVelocity: 8.0,
  walkSpeed: 6.2,
  runSpeed: 9.2,          // sprint (Shift)
  crouchSpeed: 3.4,
  adsSpeedMul: 0.68,
  groundAccel: 11,
  friction: 6.5,
  stopSpeed: 2.6,
  airAccel: 40,          // quake-style air strafe accel
  airWishCap: 0.9,       // air wish speed cap -> strafe gain without free speed
  maxHorizontal: 18,
  stepHeight: 0.62,
  coyoteTime: 0.1,
  jumpBuffer: 0.14,
  slideMinSpeed: 6.9,
  slideBoost: 3.2,
  slideMaxEntry: 13.4,
  slideFriction: 1.25,
  slideTime: 0.8,
  slideCooldown: 0.75,
  jumpPadVelocity: 14.5,
  killY: -30,
});

// Input button bit flags carried in every command.
export const BTN = Object.freeze({
  JUMP: 1,
  CROUCH: 2,
  FIRE: 4,
  ADS: 8,
  RELOAD: 16,
  NADE: 32,
  SPRINT: 64,
});

export const MATCH = Object.freeze({
  killLimit: 30,
  duration: 8 * 60,
  endScreenTime: 10,
  maxPlayers: 10,
  publicTargetPlayers: 6, // public rooms are topped up with bots to this count
});

export const DAMAGE_ZONE = Object.freeze({ HEAD: 'head', BODY: 'body', LEGS: 'legs' });
