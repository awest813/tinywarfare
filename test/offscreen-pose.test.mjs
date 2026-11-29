import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import Bots, { soldierNeedsPose } from '../src/ai/bots.js';

function camera() {
  const cam = new THREE.PerspectiveCamera(75, 1, 0.1, 200);
  cam.position.set(0, 1.7, 0);
  cam.lookAt(0, 1.7, -10);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  return cam;
}

function view(cam) {
  const frustum = new THREE.Frustum();
  const mat = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  frustum.setFromProjectionMatrix(mat);
  return { frustum, sphere: new THREE.Sphere() };
}

function bot(z, extra = {}) {
  return {
    pos: new THREE.Vector3(0, 0, z),
    yaw: 0,
    mesh: new THREE.Object3D(),
    alive: true,
    ...extra,
  };
}

test('a soldier off-camera and past shadow range is not posed; one you can see is', () => {
  const cam = camera();
  const { frustum, sphere } = view(cam);
  const shadow = 30;

  assert.equal(soldierNeedsPose(bot(-8), cam, frustum, shadow, sphere), true, 'within shadow range');
  assert.equal(soldierNeedsPose(bot(-50), cam, frustum, shadow, sphere), true, 'far but in frame');
  assert.equal(soldierNeedsPose(bot(12), cam, frustum, shadow, sphere), true, 'behind the camera, still close enough to cast');
  assert.equal(soldierNeedsPose(bot(40), cam, frustum, shadow, sphere), false, 'behind the camera and out of shadow range');
  assert.equal(
    soldierNeedsPose(bot(40, { animator: { gesture: { kind: 'lob' } } }), cam, frustum, shadow, sphere),
    true,
    'a throw already playing keeps the arm moving'
  );
  const hidden = bot(-8);
  hidden.mesh.visible = false;
  assert.equal(soldierNeedsPose(hidden, cam, frustum, shadow, sphere), false, 'a hidden body has nothing to draw');
  assert.equal(soldierNeedsPose(bot(40), null, frustum, shadow, sphere), true, 'no camera: pose everyone');
});

test('the frame poser skips the rig of a soldier the camera cannot see', () => {
  const cam = camera();
  const seen = bot(-8);
  const missed = bot(40);
  missed.fireAnim = 1;
  missed.castsShadow = true;
  const caster = new THREE.Object3D();
  caster.castShadow = true;
  missed.shadowCasters = [caster];
  let posed = 0;
  const animator = { update() { posed++; } };
  seen.animator = animator;
  missed.animator = animator;

  const brain = Object.create(Bots.prototype);
  brain.game = { state: { phase: 'live' }, camera: cam, gfx: { botShadowDistance: 30 } };
  brain.deferAnimation = true;
  brain.all = [seen, missed];
  brain.animateFrame(0.25);

  assert.equal(posed, 1, 'only the soldier in view runs the mixer');
  assert.ok(missed.mesh.position.distanceTo(missed.pos) < 1e-6, 'the skipped soldier still stands where they are');
  assert.ok(missed.fireAnim < 1, 'a muzzle kick still dies while the rig is parked');
  assert.equal(caster.castShadow, false, 'a far body drops out of the shadow pass');
  assert.equal(missed.castsShadow, false);
});
