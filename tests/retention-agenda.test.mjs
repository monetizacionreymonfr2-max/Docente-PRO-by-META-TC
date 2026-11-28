import test from 'node:test';
import assert from 'node:assert/strict';
import { reminderKind, isContactAllowed, contactKey } from '../src/lib/retentionAgenda.ts';
const now = Date.parse('2026-12-10T16:00:00Z');
test('agenda de Venezuela y fechas de vencimiento',()=>{
  assert.equal(reminderKind('2026-12-17T16:00:00Z',true,now),'before7');
  assert.equal(reminderKind('2026-12-11T16:00:00Z',true,now),'before1');
  assert.equal(reminderKind('2026-12-10T15:00:00Z',true,now),'expired');
  assert.equal(reminderKind('2026-12-10T17:00:00Z',true,now),null);
  assert.equal(reminderKind('2026-12-07T16:00:00Z',false,now),'offer');
  assert.equal(reminderKind('2026-11-25T16:00:00Z',false,now),'survey');
  assert.equal(reminderKind('2026-12-17T16:00:00Z',false,now),null);
  assert.equal(reminderKind('2026-12-07T16:00:00Z',false,Date.parse('2027-01-05T16:00:00Z')),null);
  assert.equal(reminderKind('2026-12-31T16:00:00Z',false,Date.parse('2027-01-03T16:00:00Z')),null);
  assert.equal(reminderKind('2026-12-11T02:00:00Z',true,Date.parse('2026-12-10T03:00:00Z')),'before1');
});
test('publicidad y encuesta requieren consentimiento; bloqueados excluidos',()=>{
  assert.equal(isContactAllowed('offer',false,false),false);
  assert.equal(isContactAllowed('survey',false,false),false);
  assert.equal(isContactAllowed('offer',true,false),true);
  assert.equal(isContactAllowed('before1',false,false),true);
  assert.equal(isContactAllowed('before1',true,true),false);
  assert.equal(isContactAllowed('offer',true,true),false);
});
test('clave estable por usuario, vencimiento y clase de contacto',()=>{
  assert.equal(contactKey('u','2026-12-10T12:00:00-04:00','offer'),contactKey('u','2026-12-10T16:00:00Z','offer'));
  assert.notEqual(contactKey('u','2026-12-10T16:00:00Z','offer'),contactKey('u','2026-12-10T16:00:00Z','survey'));
});
