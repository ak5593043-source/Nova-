import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNaturalTime, parsePhoneCommand } from './phoneControl.ts';

test('parseNaturalTime handles Hinglish clock times, AM/PM, kal, and relative durations', () => {
  const fixedNow = new Date('2026-12-19T10:00:00');

  const rel = parseNaturalTime('15 minute baad paani pina hai', fixedNow);
  assert.ok(rel);
  assert.equal(Math.round((rel.triggerAtMs - fixedNow.getTime()) / 60_000), 15);

  const evening = parseNaturalTime('mujhe shaam 7 baje padhai ka reminder lagao', fixedNow);
  assert.ok(evening);
  assert.equal(evening.hour, 19);
  assert.equal(evening.minute, 0);

  const tomorrowMorning = parseNaturalTime('kal subah 6:30 baje alarm lagao', fixedNow);
  assert.ok(tomorrowMorning);
  assert.equal(tomorrowMorning.hour, 6);
  assert.equal(tomorrowMorning.minute, 30);
  assert.equal(new Date(tomorrowMorning.triggerAtMs).getDate(), 20);
});

test('parsePhoneCommand parses study reminders, WhatsApp messages, alarms, timers, flashlight, volume, calls, and apps', () => {
  const fixedNow = new Date('2026-12-19T10:00:00');

  const rem = parsePhoneCommand('mujhe raat 8 baje remind karna ki padhai hai', fixedNow);
  assert.ok(rem);
  assert.equal(rem.type, 'reminder');
  assert.equal(rem.hour, 20);
  assert.ok(rem.reminderTitle?.toLowerCase().includes('padhai'));

  const wa = parsePhoneCommand('Rahul ko WhatsApp pe message bhejo ki main 10 minute mein aa raha hoon', fixedNow);
  assert.ok(wa);
  assert.equal(wa.type, 'whatsapp');
  assert.equal(wa.contactName, 'Rahul');
  assert.ok(wa.message?.includes('main 10 minute mein aa raha hoon'));

  const waNeedInfo = parsePhoneCommand('usko watsep se massage karna hai', fixedNow);
  assert.ok(waNeedInfo);
  assert.equal(waNeedInfo.type, 'whatsapp');
  assert.equal(waNeedInfo.needsFollowUp, true);

  const alarm = parsePhoneCommand('subah 6 baje alarm lagao', fixedNow);
  assert.ok(alarm);
  assert.equal(alarm.type, 'alarm');
  assert.equal(alarm.hour, 6);

  const timer = parsePhoneCommand('5 minute ka timer lagao', fixedNow);
  assert.ok(timer);
  assert.equal(timer.type, 'timer');
  assert.equal(timer.seconds, 300);

  const torchOn = parsePhoneCommand('flashlight on karo', fixedNow);
  assert.ok(torchOn);
  assert.equal(torchOn.type, 'flashlight');
  assert.equal(torchOn.enabled, true);

  const torchOff = parsePhoneCommand('torch band karo', fixedNow);
  assert.ok(torchOff);
  assert.equal(torchOff.type, 'flashlight');
  assert.equal(torchOff.enabled, false);

  const volUp = parsePhoneCommand('volume badhao', fixedNow);
  assert.ok(volUp);
  assert.equal(volUp.type, 'volume');
  assert.equal(volUp.volumeAction, 'up');

  const call = parsePhoneCommand('9876543210 pe call lagao', fixedNow);
  assert.ok(call);
  assert.equal(call.type, 'call');
  assert.equal(call.phone, '919876543210');

  const yt = parsePhoneCommand('YouTube kholo', fixedNow);
  assert.ok(yt);
  assert.equal(yt.type, 'open_app');
  assert.equal(yt.appKey, 'youtube');

  const wifi = parsePhoneCommand('Wi-Fi settings kholo', fixedNow);
  assert.ok(wifi);
  assert.equal(wifi.type, 'open_settings');
  assert.equal(wifi.settingKey, 'wifi');

  // Normal Q&A should NOT be intercepted
  assert.equal(parsePhoneCommand('Photosynthesis kya hota hai explain karo', fixedNow), null);
});

test('parsePhoneCommand parses accessibility permission, power-button assistant setup, and global system actions', () => {
  const fixedNow = new Date('2026-12-19T10:00:00');

  const acc = parsePhoneCommand('accessibility permission on karo', fixedNow);
  assert.ok(acc);
  assert.equal(acc.type, 'accessibility_setup');

  const accTypo = parsePhoneCommand('acsebility parmession chalu karo', fixedNow);
  assert.ok(accTypo);
  assert.equal(accTypo.type, 'accessibility_setup');

  const assist = parsePhoneCommand('power button setup karo', fixedNow);
  assert.ok(assist);
  assert.equal(assist.type, 'assistant_setup');

  const shot = parsePhoneCommand('screenshot lo', fixedNow);
  assert.ok(shot);
  assert.equal(shot.type, 'system_action');
  assert.equal(shot.systemActionKey, 'screenshot');

  const back = parsePhoneCommand('back karo', fixedNow);
  assert.ok(back);
  assert.equal(back.type, 'system_action');
  assert.equal(back.systemActionKey, 'back');

  const home = parsePhoneCommand('home jao', fixedNow);
  assert.ok(home);
  assert.equal(home.type, 'system_action');
  assert.equal(home.systemActionKey, 'home');

  const recents = parsePhoneCommand('recent apps dikhao', fixedNow);
  assert.ok(recents);
  assert.equal(recents.type, 'system_action');
  assert.equal(recents.systemActionKey, 'recents');

  const notif = parsePhoneCommand('notifications kholo', fixedNow);
  assert.ok(notif);
  assert.equal(notif.type, 'system_action');
  assert.equal(notif.systemActionKey, 'notifications');

  const quick = parsePhoneCommand('quick settings kholo', fixedNow);
  assert.ok(quick);
  assert.equal(quick.type, 'system_action');
  assert.equal(quick.systemActionKey, 'quick_settings');

  const lock = parsePhoneCommand('lock screen', fixedNow);
  assert.ok(lock);
  assert.equal(lock.type, 'system_action');
  assert.equal(lock.systemActionKey, 'lock_screen');
});

