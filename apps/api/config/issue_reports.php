<?php

/*
| Report an issue (127): every signed-in user may send what looks wrong, with a screenshot, a voice message and the
| page's link, while this is on (the testing phase) and the company has not switched it off in its settings.
| Files are kept like attachments: private storage outside the web root, one folder per company, under issues/.
*/
return [
    'enabled' => (bool) env('ISSUE_REPORTS_ENABLED', true),
    'max_bytes' => 5 * 1024 * 1024,   // a screenshot or a voice message
    'voice_seconds' => 180,
    'per_hour' => 20,                 // reports and answers with files, per person
];
