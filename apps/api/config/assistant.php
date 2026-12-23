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
|
| 'on_device' lets the panel offer the AI some browsers carry on the person's own computer (Chrome's built-in model),
| once the person says yes. Off until it has passed its test on a computer that has it (ASSISTANT_ON_DEVICE=true): the
| model runs in the browser, nothing is sent to it from here, and nothing it writes is used for a figure.
*/
return [
    'enabled' => (bool) env('ASSISTANT_ENABLED', true),
    'on_device' => (bool) env('ASSISTANT_ON_DEVICE', false),
];
