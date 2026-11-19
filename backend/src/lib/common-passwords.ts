/**
 * Common-password blocklist (D-43). Only entries of 8+ characters matter because shorter
 * passwords are already rejected by the length rule. Compared case-insensitively.
 * Source: well-known public "most common passwords" lists, filtered to length >= 8,
 * plus institute-specific guesses. This is a fixed, offline list (no external API).
 */
export const COMMON_PASSWORDS: ReadonlySet<string> = new Set(
  [
    'password', 'password1', 'password12', 'password123', 'password1234', 'password!', 'password@123',
    'passw0rd', 'p@ssw0rd', 'p@ssword', 'pa$$word', 'passpass', 'mypassword', 'newpassword',
    'changeme', 'changeme1', 'changeme123', 'welcome1', 'welcome123', 'welcome@123', 'letmein1',
    'letmein123', 'iloveyou', 'iloveyou1', 'iloveyou123', 'sunshine', 'sunshine1', 'princess',
    'princess1', 'football', 'football1', 'baseball', 'basketball', 'superman', 'batman123',
    'starwars', 'trustno1', 'whatever', 'master123', 'masterkey', 'jennifer', 'michelle',
    'computer', 'computer1', 'internet', 'qwertyui', 'qwertyuiop', 'qwerty12', 'qwerty123',
    'qwerty1234', 'qwerty@123', 'asdfghjk', 'asdfghjkl', 'zxcvbnm1', 'zxcvbnm123', '1q2w3e4r',
    '1q2w3e4r5t', 'q1w2e3r4', 'q1w2e3r4t5', '1qaz2wsx', 'zaq12wsx', 'abcd1234', 'abc12345',
    'abcdefgh', 'abcdefg1', 'a1b2c3d4', 'aa123456', 'admin123', 'admin1234', 'admin@123',
    'administrator', 'root1234', 'test1234', 'test@123', 'testtest', 'user1234', 'guest123',
    '12345678', '123456789', '1234567890', '0123456789', '87654321', '98765432', '987654321',
    '11111111', '111111111', '00000000', '12121212', '11223344', '12341234', '123123123',
    '12344321', '22222222', '55555555', '66666666', '88888888', '99999999', '123456789a',
    '12345678a', '1234567a', 'a12345678', '123456abc', '123qweasd', 'qweasdzxc', 'iloveindia',
    'india123', 'india@123', 'bharat123', 'jaihind123', 'krishna123', 'ganesh123', 'hanuman123',
    'shivshakti', 'omnamahshivay', 'sairam123', 'jaishreeram', 'cricket1', 'cricket123',
    'sachin123', 'dhoni007', 'virat123', 'mumbai123', 'delhi123', 'jhansi123', 'jhansi@123',
    'student1', 'student123', 'student@123', 'teacher1', 'teacher123', 'teacher@123',
    'chemistry', 'chemistry1', 'chemistry123', 'chemistrypoint', 'chemistry@123', 'physics123',
    'maths123', 'biology123', 'science123', 'coaching', 'coaching123', 'coachingos',
    'coachingos1', 'coachingos123', 'jee12345', 'jeemains', 'jeeadvanced', 'neet1234',
    'neet2026', 'neet2027', 'school123', 'college123', 'monkey123', 'dragon123', 'shadow123',
    'michael1', 'charlie1', 'jordan23', 'liverpool', 'chelsea1', 'arsenal1', 'pokemon1',
    'minecraft', 'fortnite', 'freefire', 'pubg1234', 'samsung1', 'iphone123', 'google123',
    'facebook', 'instagram', 'whatsapp', 'youtube1', 'secret123', 'mustang1', 'access14',
    'hello123', 'hello1234', 'hellohello', 'goodluck', 'blessed1', 'loveyou1', 'lovelove',
    'family123', 'mother123', 'father123', 'summer2024', 'summer2025', 'winter2025',
    'spring2026', 'autumn2026', 'january1', 'december', 'november', 'september',
  ].map((p) => p.toLowerCase()),
);
