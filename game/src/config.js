// TURBO APEX GP — shared constants: track shape, car sizes, physics, palette.
// One source of truth for every module; nothing here touches the DOM.

export const CONFIG = {
  WIDTH: 1280,
  HEIGHT: 800,
  laps: 3,
  kmhScale: 1.25, // world units/sec -> displayed km/h
  displayScale: 1.55, // chase-camera zoom
  titleScale: 1.05, // wide zoom for the title / start scenes
  halfWidth: 58, // road half-width in world units
  carLength: 46,
  carWidth: 24,
  collisionRadius: 26,

  // Closed loop, 16 control points, driven in the order listed.
  controlPoints: [
    [0, -700], [500, -780], [950, -620], [1150, -250],
    [1000, 150], [1150, 520], [850, 800], [350, 720],
    [0, 860], [-450, 780], [-900, 860], [-1200, 550],
    [-1050, 150], [-1250, -200], [-950, -560], [-450, -620],
  ],

  colors: {
    player: '#22d3ee',
    ai: ['#ef4444', '#f59e0b', '#a855f7', '#22c55e', '#f8fafc'],
    grass: '#2f9e44',
    grassLight: '#37b24d',
    grassDark: '#26823a',
    asphalt: '#3a3f4a',
    kerbRed: '#dc2626',
    kerbWhite: '#f8fafc',
  },

  physics: {
    maxSpeed: 265, // world units/sec on road
    accel: 130,
    brake: 200,
    reverseMax: 40,
    offTrackCap: 90, // grass bites: top speed off the road
  },
};
