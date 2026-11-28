// Grenade feel: a throw into a wall you are hugging still banks off it, a
// hard bounce announces itself, and a replica draws the host's grenade
// instead of waiting for the explosion to appear in empty air.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import Combat from '../src/combat/combat.js';
import { EventBus } from '../src/shared/events.js';

function wallWorld(wallZ) {
  return {
    raycast(o, d, max) {
      let best = null;
      const consider = (t, normal) => {
        if (t >= 0 && t <= max && (!best || t < best.distance)) {
          best = { distance: t, point: o.clone().addScaledVector(d, t), normal };
        }
      };
      if (d.y < -1e-8) consider(-o.y / d.y, new THREE.Vector3(0, 1, 0));
      if (d.z < -1e-8 && o.z > wallZ) consider((wallZ - o.z) / d.z, new THREE.Vector3(0, 0, 1));
      return best;
    },
  };
}

test('a throw into a wall at arm\'s length banks off it', () => {
  const events = new EventBus();
  const bounces = [];
  events.on('grenade:bounce', (e) => bounces.push(e));
  const game = {
    events,
    world: wallWorld(-0.2),
    scene: { add() {} },
    player: { team: 'ct', alive: true, position: new THREE.Vector3(), velocity: new THREE.Vector3() },
    bots: { all: [] },
    multiplayer: null,
    state: { phase: 'live' },
  };
  const combat = new Combat(game);
  events.emit('grenade:throw', {
    type: 'hegrenade',
    origin: new THREE.Vector3(0, 1.5, 0),
    dir: new THREE.Vector3(0, 0, -1),
    strength: 14,
    thrower: game.player,
  });
  const p = combat._projectiles.find((item) => item.active);
  let crossed = false;
  for (let i = 0; i < 15; i++) {
    combat._updateProjectiles(1 / 60);
    if (p.pos.z < -0.19) crossed = true;
  }
  assert.equal(crossed, false, 'the frag stays on the near side of the wall');
  assert.ok(p.vel.z > 4, `it comes back at ${p.vel.z.toFixed(2)} m/s, not a 2 m/s drop`);
  assert.ok(p.pos.z > 0.6, `and it has cleared the corner (${p.pos.z.toFixed(2)})`);
  assert.ok(bounces.length >= 1 && bounces[0].speed > 5, 'the bank is loud enough to hear');
});

test('a replica draws the host grenade and the smoke, and does not detonate either', () => {
  const events = new EventBus();
  let authority = false;
  let booms = 0;
  events.on('fx:explosion', () => booms++);
  const game = {
    events,
    scene: { add() {} },
    player: null,
    bots: { all: [] },
    state: { phase: 'live' },
    multiplayer: { active: true, isAuthority: () => authority },
  };
  const combat = new Combat(game);
  const snapshot = {
    projectiles: [{
      type: 'hegrenade',
      pos: { x: 1, y: 2, z: 3 },
      vel: { x: 6, y: 0, z: 0 },
      spin: { x: 0, y: 0, z: 0 },
      fuse: 1,
    }],
    smokes: [{ pos: { x: 5, y: 1, z: 5 }, radius: 3.2, remaining: 10 }],
  };
  combat.applyNetworkSnapshot(snapshot);
  const shown = combat._projectiles.filter((item) => item.active);
  assert.equal(shown.length, 1);
  assert.equal(shown[0].mesh.visible, true);
  assert.equal(shown[0].replica, true);
  assert.ok(Math.abs(shown[0].pos.x - 1) < 1e-6);
  assert.equal(combat.smokes.length, 1, 'the radar can see the cloud');
  assert.equal(combat.losBlocked({ x: 0, y: 1, z: 5 }, { x: 9, y: 1, z: 5 }), true);

  combat.update(0.1);
  assert.equal(booms, 0, 'coasting does not explode');
  assert.ok(shown[0].pos.x > 1.4, 'it coasts on the replicated velocity');

  combat.applyNetworkSnapshot({ projectiles: [], smokes: [] });
  assert.equal(combat._projectiles.filter((item) => item.active).length, 0);
  assert.equal(combat.smokes.length, 0);

  // Taking the authority lease hands the same grenade back to the simulation.
  combat.applyNetworkSnapshot({
    projectiles: [{
      type: 'hegrenade',
      pos: { x: 0, y: 1, z: 0 },
      vel: { x: 0, y: 0, z: 0 },
      fuse: 0.05,
    }],
    smokes: [],
  });
  authority = true;
  assert.equal(combat.resumeNetworkAuthority(), true);
  const live = combat._projectiles.find((item) => item.active);
  assert.equal(live.replica, false);
  combat.update(0.1);
  assert.equal(booms, 1, 'once it is the authority, the fuse goes off');
});
