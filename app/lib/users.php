<?php
/**
 * lib/users.php — the accounts that can sign in (pre-made: there is no sign-up page).
 *
 * Students never sign in: they stay anonymous and only enter the class code.
 * Staff, lecturers and course reps sign in with their email and password.
 * Passwords are never stored, only their bcrypt hashes. To add a person, copy a line,
 * give them a new id, email, name and role, and make a hash with:
 *   php -r "echo password_hash('their-password', PASSWORD_DEFAULT);"
 *
 * This is a .php file so that, even if a browser asks for it, the server runs it and
 * shows nothing: the emails and hashes are never sent out.
 * The demo passwords are given to markers in the team's report, not written here.
 *
 * id:   short, letters, digits and dashes only (it goes inside the sign-in cookie)
 * role: staff (moderator) | lecturer | rep
 */

return [
    ['id' => 'u-staff',    'email' => 'staff@demo.lsbu.ac.uk',    'name' => 'WET Staff Team',    'role' => 'staff',
     'hash' => '$2y$10$yRtPxg0ZH3x9FCl7nAz75eVbVxCgJOvUolutsljqK9QsBisoWv/Ru'],
    ['id' => 'u-lecturer', 'email' => 'lecturer@demo.lsbu.ac.uk', 'name' => 'WET Module Lecturer', 'role' => 'lecturer',
     'hash' => '$2y$10$TrOz7GKIXgJjF9anrkHpBeFOlzxsNdKrAdyTWm.jKIic4uSb7TjDK'],
    ['id' => 'u-rep',      'email' => 'rep@demo.lsbu.ac.uk',      'name' => 'BSc IT Course Rep',  'role' => 'rep',
     'hash' => '$2y$10$G.yNqmusYAd6KBrEcrhooubdWwvdmQOm6MWYm8VBuhlYbAsha03G.'],
];
