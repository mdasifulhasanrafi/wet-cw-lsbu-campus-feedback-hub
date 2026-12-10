<?php
/**
 * lib/categories.php — the one list of categories and topic tags used by every endpoint.
 * The JavaScript copy is in assets/js/ui.js: keep the two in step.
 *
 * The first three categories are the ones the CW2 brief asks for (Theme 5).
 * Tags can only be used with "General / Other", to say what the suggestion is about.
 */

declare(strict_types=1);

const CATEGORY_LABELS = [
    'lecture'    => 'Lecture Feedback',
    'lab'        => 'Lab Equipment',
    'revision'   => 'Revision Request',
    'assessment' => 'Assessment & Deadlines',
    'online'     => 'Moodle & Online Learning',
    'timetable'  => 'Timetable & Rooms',
    'support'    => 'Support & Wellbeing',
    'general'    => 'General / Other',
];

const TAG_LABELS = [
    // Campus & facilities
    'library'       => 'Library',
    'study-spaces'  => 'Study spaces',
    'wifi-it'       => 'Wi-Fi & IT',
    'printing'      => 'Printing',
    'catering'      => 'Catering & food',
    'accessibility' => 'Accessibility',
    'safety'        => 'Safety & security',
    // Student life
    'clubs'         => 'Clubs & societies',
    'union'         => "Students' Union",
    'events'        => 'Events',
    'travel'        => 'Travel & transport',
    // Course & career
    'careers'       => 'Placements & careers',
    'communication' => 'Communication from staff',
    'organisation'  => 'Course organisation',
    'site'          => 'Feedback on this site',
];

const TAG_CATEGORY = 'general';
const MAX_TAGS = 3;

// Who a suggestion is for ("For: Module team" on the card).
const AUDIENCE_LABELS = [
    'module'   => 'Module team',
    'course'   => 'Course leader & team',
    'it'       => 'Lab & IT support',
    'library'  => 'Library',
    'support'  => 'Student support',
    'estates'  => 'Timetabling & estates',
    'union'    => "Students' Union",
    'everyone' => 'Everyone',
];

// Who posted it ("From: Course Rep" on the card). Students are always anonymous;
// the other three are verified by signing in (see lib/security.php).
const AUTHOR_LABELS = [
    'student'  => 'Anonymous student',
    'rep'      => 'Course Rep',
    'lecturer' => 'Lecturer',
    'staff'    => 'Staff',
];

/**
 * Check the tags sent with a suggestion. Returns the clean list, or an error message.
 * Rules: only with General / Other, only known tags, no repeats, at most 3.
 */
function clean_tags($tags, string $category)
{
    if ($tags === null || $tags === []) {
        return [];
    }
    if (!is_array($tags) || array_values($tags) !== $tags) {
        return 'tags must be a list'; // a JSON object like {"a": "library"} is refused too
    }
    if ($category !== TAG_CATEGORY) {
        return 'Tags can only be added to General / Other suggestions';
    }
    $clean = [];
    foreach ($tags as $tag) {
        if (!is_string($tag) || !array_key_exists($tag, TAG_LABELS)) {
            return 'Unknown tag';
        }
        $clean[$tag] = true; // drops repeats
    }
    if (count($clean) > MAX_TAGS) {
        return 'Choose at most ' . MAX_TAGS . ' tags';
    }
    return array_keys($clean);
}
