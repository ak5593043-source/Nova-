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

test('parsePhoneCommand keeps power-button Digital Assistant setup and gracefully explains Accessibility removal for Play Protect compliance', () => {
  const fixedNow = new Date('2026-12-19T10:00:00');

  const acc = parsePhoneCommand('accessibility permission on karo', fixedNow);
  assert.ok(acc);
  assert.equal(acc.type, 'accessibility_setup');
  assert.equal(acc.needsFollowUp, true);
  assert.ok(acc.replyText.toLowerCase().includes('play protect'));

  const accTypo = parsePhoneCommand('acsebility parmession chalu karo', fixedNow);
  assert.ok(accTypo);
  assert.equal(accTypo.type, 'accessibility_setup');
  assert.equal(accTypo.needsFollowUp, true);

  const assist = parsePhoneCommand('power button setup karo', fixedNow);
  assert.ok(assist);
  assert.equal(assist.type, 'assistant_setup');

  // Removed Accessibility global actions should no longer be intercepted as native system actions
  assert.equal(parsePhoneCommand('screenshot lo', fixedNow), null);
  assert.equal(parsePhoneCommand('back karo', fixedNow), null);
  assert.equal(parsePhoneCommand('home jao', fixedNow), null);
  assert.equal(parsePhoneCommand('recent apps dikhao', fixedNow), null);
  assert.equal(parsePhoneCommand('notifications kholo', fixedNow), null);
  const quick = parsePhoneCommand('quick settings kholo', fixedNow);
  assert.ok(quick);
  assert.equal(quick.type, 'open_app');
  assert.equal(quick.appKey, 'settings');
  assert.equal(parsePhoneCommand('lock screen', fixedNow), null);
});

test('parsePhoneCommand parses Instagram profile/search/DM, YouTube, Maps, Spotify, Web search, and multi-step chains', () => {
  const fixedNow = new Date('2026-12-19T10:00:00');

  const igProfile = parsePhoneCommand('Instagram open karo aur virat.kohli search karo', fixedNow);
  assert.ok(igProfile);
  assert.equal(igProfile.type, 'instagram_action');
  assert.equal(igProfile.username, 'virat.kohli');

  const igSearchName = parsePhoneCommand('Instagram kholo aur Rahul Sharma search karo', fixedNow);
  assert.ok(igSearchName);
  assert.equal(igSearchName.type, 'instagram_action');
  assert.equal(igSearchName.instagramMode, 'search');
  assert.ok(igSearchName.query?.toLowerCase().includes('rahul'));

  const igDm = parsePhoneCommand('Instagram kholo aur @rahul_sharma ko message bhejo hello bhai', fixedNow);
  assert.ok(igDm);
  assert.equal(igDm.type, 'instagram_action');
  assert.equal(igDm.instagramMode, 'dm');
  assert.equal(igDm.username, 'rahul_sharma');
  assert.ok(igDm.message?.toLowerCase().includes('hello'));

  const ytSearch = parsePhoneCommand('YouTube kholo aur Arijit Singh songs search karo', fixedNow);
  assert.ok(ytSearch);
  assert.equal(ytSearch.type, 'youtube_search');
  assert.ok(ytSearch.query?.toLowerCase().includes('arijit'));

  const mapsNav = parsePhoneCommand('Google Maps kholo aur Delhi airport directions dikhao', fixedNow);
  assert.ok(mapsNav);
  assert.equal(mapsNav.type, 'maps_search');
  assert.equal(mapsNav.navigate, true);
  assert.ok(mapsNav.query?.toLowerCase().includes('delhi'));

  const spotify = parsePhoneCommand('Spotify kholo aur lo-fi beats bajao', fixedNow);
  assert.ok(spotify);
  assert.equal(spotify.type, 'spotify_search');
  assert.ok(spotify.query?.toLowerCase().includes('lo-fi'));

  const web = parsePhoneCommand('Chrome kholo aur today weather search karo', fixedNow);
  assert.ok(web);
  assert.equal(web.type, 'web_search');
  assert.ok(web.query?.toLowerCase().includes('weather'));

  const chain = parsePhoneCommand('Torch on karo aur volume badhao', fixedNow);
  assert.ok(chain);
  assert.equal(chain.type, 'chain');
  assert.equal(chain.steps?.length, 2);
  assert.equal(chain.steps?.[0].type, 'flashlight');
  assert.equal(chain.steps?.[1].type, 'volume');
});

test('parsePhoneCommand does not hijack WhatsApp in-app search commands as Google web_search', () => {
  const fixedNow = new Date('2026-12-19T10:00:00');
  assert.equal(parsePhoneCommand('WhatsApp kholo aur Suman Kumar search karo', fixedNow), null);
  assert.equal(parsePhoneCommand('Open WhatsApp and search for Suman Kumar', fixedNow), null);
  assert.equal(parsePhoneCommand('Telegram kholo aur Rahul search karo', fixedNow), null);
  assert.equal(parsePhoneCommand('Settings kholo aur battery check karo', fixedNow), null);
});
