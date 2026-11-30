import { describe, expect, it } from 'vitest';

import {
  accountSetupEmail,
  announcementNotificationEmail,
  deletionRecoveryEmail,
  invitationEmail,
  roleChangeEmail,
  seasonAddedEmail,
  emailChangedNoticeEmail,
  newEmailVerificationEmail,
  verificationEmail,
} from '../src/email/templates.js';

describe('auth email templates', () => {
  it('includes a plain-text fallback and escapes attacker-controlled URL markup', () => {
    const message = verificationEmail(
      'member@example.org',
      'https://rsp.example.org/verify?next=<script>alert("x")</script>',
    );
    expect(message.text).toContain('https://rsp.example.org/verify');
    expect(message.html).not.toContain('<script>');
    expect(message.html).toContain('&lt;script&gt;');
  });

  it('states the exact UTC deletion recovery deadline', () => {
    const message = deletionRecoveryEmail(
      'member@example.org',
      'https://rsp.example.org/recover',
      new Date('2026-09-12T00:00:00.000Z'),
    );
    expect(message.text).toContain('2026-09-12T00:00:00.000Z');
  });
});

it('invitation messages escape names and describe accepting with the invited email', () => {
  const message = invitationEmail(
    'member@example.test',
    '<b>Member</b>',
    'Summer <2026>',
    'student',
    'https://rsp.test/invitations/accept#token=token',
  );
  expect(message.text).toContain('expires in 14 days');
  expect(message.text).toContain('using this email address, then accept');
  expect(message.html).toContain('&lt;b&gt;Member&lt;/b&gt;');
  expect(message.html).not.toContain('<b>');
});

it('role change messages name both roles and escape markup', () => {
  const message = roleChangeEmail(
    'member@example.test',
    '<b>Member</b>',
    'Summer <2026>',
    'mentor',
    'student',
    'https://rsp.test/seasons/summer-2026',
  );
  expect(message.subject).toBe('You are now a mentor in Summer <2026>');
  expect(message.text).toContain('changed from student to mentor');
  expect(message.text).toContain('https://rsp.test/seasons/summer-2026');
  expect(message.html).toContain('&lt;b&gt;Member&lt;/b&gt;');
  expect(message.html).not.toContain('<b>');
});

it('invitation messages name the inviter in the footer and repeat the link as text', () => {
  const url = 'https://rsp.test/invitations/accept#token=token';
  const message = invitationEmail(
    'member@example.test',
    'Member',
    'Summer 2026',
    'student',
    url,
    'Ravi <Admin>',
  );
  expect(message.subject).toBe(
    'Your Invitation to the RSP Website (Summer 2026)',
  );
  expect(message.html).toContain('Ravi &lt;Admin&gt;');
  expect(message.html).toContain('If the button doesn’t work');
  const html = message.html ?? '';
  expect(html.indexOf('rsp-logo.png')).toBeLessThan(html.indexOf('Member'));
  expect(message.text).toContain('Ravi <Admin>, Ravi’s Study Program');
});

it('season added messages say no action is needed and link to the season', () => {
  const message = seasonAddedEmail(
    'member@example.test',
    '<b>Member</b>',
    'Summer <2026>',
    'mentor',
    'https://rsp.test/seasons/summer-2026',
    'Ravi',
  );
  expect(message.subject).toBe(
    "You've Been Added to the RSP Website (Summer <2026>)",
  );
  expect(message.text).toContain(
    "You've been added to the Summer <2026> season of RSP as a mentor.",
  );
  expect(message.text).toContain('no further action is required');
  expect(message.text).toContain(
    'Open Summer <2026>: https://rsp.test/seasons/summer-2026',
  );
  expect(message.text).toContain('Ravi, Ravi’s Study Program');
  expect(message.html).toContain('&lt;b&gt;Member&lt;/b&gt;');
  expect(message.html).not.toContain('<b>');
});

it('season added messages tell someone who has never signed in how to set a password', () => {
  const message = seasonAddedEmail(
    'member@example.test',
    'Member',
    'Summer 2026',
    'mentor',
    'https://rsp.test/seasons/summer-2026',
    'Ravi',
    true,
  );
  expect(message.text).toContain('To sign in for the first time');
  expect(message.text).toContain('"Forgot password?"');
  expect(message.text).not.toContain('Sign in as usual');
});

it('account setup invitations say they are in the season and link to set a password', () => {
  const url =
    'https://rsp.test/api/auth/reset-password/token?callbackURL=%2Freset-password%3Fsetup%3Dtrue';
  const message = accountSetupEmail(
    'member@example.test',
    '<b>Member</b>',
    'Summer 2026',
    'mentor',
    url,
    'Ravi',
  );
  expect(message.subject).toBe(
    'Your Invitation to the RSP Website (Summer 2026)',
  );
  expect(message.text).toContain(
    "You've been invited to join the Summer 2026 season of RSP as a mentor.",
  );
  expect(message.text).toContain('have been added to the season');
  expect(message.text).toContain(`Set Up Your Account: ${url}`);
  expect(message.text).toContain('expires in 14 days');
  expect(message.html).not.toContain('<b>');
});

it('email change messages verify the new address and tell the old one without naming the new', () => {
  const verify = newEmailVerificationEmail(
    'new@example.test',
    'https://rsp.example/api/auth/verify-email?token=b',
  );
  expect(verify.subject).toBe('Verify your new RSP email address');
  expect(verify.text).toContain('finish changing your RSP email');
  const notice = emailChangedNoticeEmail(
    'old@example.test',
    'https://rsp.example/sign-in',
  );
  expect(notice.to).toBe('old@example.test');
  expect(notice.subject).toBe('Your RSP email was changed');
  expect(notice.text).toContain('contact your season coordinator');
  expect(notice.text).not.toContain('new@example.test');
});

it('announcement notifications link directly to the inbox item and escape markup', () => {
  const message = announcementNotificationEmail(
    'student@example.test',
    '<b>Jordan</b>',
    'Week 1 <Kickoff>',
    'https://rsp.test/announcements/00000000-0000-7000-8000-00000000a001',
    'Please finish before <Sunday>.',
    'Avery <Director>',
  );
  expect(message.subject).toBe('New RSP Announcement: Week 1 <Kickoff>');
  expect(message.text).toContain('Please finish before <Sunday>.');
  expect(message.text).toContain(
    'Open Announcement: https://rsp.test/announcements/00000000-0000-7000-8000-00000000a001',
  );
  expect(message.html).toContain('&lt;b&gt;Jordan&lt;/b&gt;');
  expect(message.html).toContain('Avery &lt;Director&gt;');
  expect(message.html).not.toContain('<b>');
});
