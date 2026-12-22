<?php

declare(strict_types=1);

/*
| The assistant: the Help panel on every page (what the page is for, answers to how-to questions from the user guide)
| and, as its steps land, guided tours, suggestions and checks. Built in: it runs in the person's browser and in this
| API, calls no outside service and costs nothing to run. It never saves, approves, posts, pays, sends or deletes;
| it prepares, and a person saves.
|
| 'enabled' switches it off for every company at once (ASSISTANT_ENABLED=false). Each company also has its own switch
| in Settings (companies.settings.assistant, audited), and every role may use it (permission assistant.use).
*/
return [
    'enabled' => (bool) env('ASSISTANT_ENABLED', true),
];
