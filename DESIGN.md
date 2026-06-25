# Kanji Organization

There are 2136 Jouyou kanji. Students learn subsets of these kanji in grades 1-6
(elementary school) and throughout middle school (represented in our JSON kanji
database as the singular grade 8). There are this many kanji in each grade:

```
Grade   Count
1       80
2       160
3       200
4       202
5       193
6       191
8       1110
```

Most kanji in the jouyou kanji database are assigned a frequency rank
representing how often these kanji appear relative to other kanji in a large
collection of texts. The lower the number, the more frequent the kanji. All
kanji in grades 1-6 feature a frequency rank. Of the 1110 kanji in grade 8, all
but 99 feature a frequency rank.

The kanji groups used in this tool are separated into 12 levels. The first 6
are the 6 grades of elementary school. The kanji in each level are sorted by
frequency rank, with lower ranks being shown first. Grade "8" is sorted by
frequency rank and then divided into 6 groups of 185 kanji. The last group
contains the 99 kanji without a frequency rank. The rank-less kanji come after
the kanji that feature a rank but are otherwise given no particular order. The
6 groups for grade 8 are called "8.1", "8.2", ..., "8.6".

# SRS

The spaced repetition system used for kanji features a finite set of intervals.
Intervals are assigned an integer ID in the implementation. The scheduler uses
the ID to determine scheduling behavior.

```
Interval ID   Meaning or Time
0             New -- user has not started learning the corresponding item
1             6  hours
2             12 hours
3             1  day
4             2  days
5             4  days
6             8  days
7             16 days
8             1  month
9             2  months
20            Complete -- item will no longer appear in reviews
30            Suspended -- item will not appear in reviews
```

A month is taken to be 30 days.

Items with Interval 0 (new) are not shown in reviews until the user selects to
start learning the item. Once selected for learning, the user is shown the item
for the sake of study (but also then immediately quizzed on the item)
and then the item is assigned the first timed interval, interval 1, meaning that
the item will be available for review again in 6 hours.

When a user reviews an item and answers the review prompt correctly, we
determine the item's next assigned interval as follows:

1. take the review time delta (rtd) between now and the time the user last
   reviewed the item
1. subtract the interval time delta (itd) of the interval following the item's
   currently assigned interval from the review time delta (that is, `rtd - itd`)
1. if the difference is zero or greater, assign the interval corresponding to
   `itd` to the item, and then go to the step immediately above; if the
   difference is negative, stop

This way, users can potentially get credit for multiple intervals if users go
a long time between reviews. However, if the remaining review time delta falls
just short of the next review interval, the user must wait the full next
interval before seeing the item again.

Additionally, the time for each interval is measured from the end time of the
previous interval, meaning that interval ID 2 (12 hours) is at least 18 hours
(6 + 12) from the time the user transitioned from interval 0 to interval 1.

The approximate minimum time required to complete an item is 122 days or roughly
4 months using the previously-stated number of days per month.

Here is an example of computing the next interval. The user transitions an
item from interval ID 3 (1 day) to interval ID 4 (2 days). The user then waits
15 days until they review again, and they get the review correct. From interval
ID 4, the next ID is 5 with an interval of 4 days. 15 - 4 is 11, so the item
gets its assigned ID bumped to 5, and we see how far the remaining review time
delta progresses through the intervals. The next ID is 6 (8 days), so 11 - 8
is 3. The item gets bumped to interval ID 6, and we repeat. The next ID is 7,
which is 16 days. The user is technically 3 days into this interval, but 3 - 16
is negative, so the item stays at interval ID 6, and the time until next review
(16 days later) starts now, discarding the 3 days remaining in the review time
delta.

The user can configure what happens when they answer an item incorrectly. They
can either have the item reset back to interval ID 1, as if they had completely
forgotten the item and want to start over, or they can have the item reset to
the interval ID just before the item's current interval ID (the minimum being
interval ID 1).

We support only these two automatic behaviors for simplicity. One consequence
of this is that if an item was at, say, interval ID 3 and the user waited 2
months before their next review, and the user did not get the review correct,
the item will either be assigned interval ID 1 or 2 depending on the user's
configuration.

For the sake of gamification, we cap the maximum interval and feature a
completed state, interval ID 20. At this point, the item will no longer
appear for review.

There are gaps in the interval IDs (for example, between the last reviewing
interval and the completed interval) to reserve contiguous IDs for potential
future use.

In the event a user does not want to learn a particular item (maybe they have
already committed it to memory previously), the user can suspend the item.
Suspended items do not appear for review.

Users can change an item's interval at any time. The following changes are
supported:

- suspend an item
- un-suspend an item; the item's interval ID returns to whatever value it had
  at the time the item was suspended, and no credit toward the next interval
  is given for time passed while the item was in the suspended state
- set the interval to any lower value; this means a user can bring a completed
  item back into scheduling or even return an item to the pool of new items

# Learning Order

The tool provides a default kanji learning order which introduces kanji to the
user starting in group 1 and advancing through the groups sequentially. The
groups are organized as noted in the _Kanji Organization_ section. The general
idea is that the user learns kanji in the general order they are taught in
school in Japan, further refined via the frequency rank sorting.

Users can also browse the entire collection of kanji they have not learned and
manually select kanji to start learning at will. This way a user can start
learning anything they want at any time.

There is no limit to how many kanji a user can start learning in a day. Users
could start learning the entire set of kanji if they wanted to. Users new to
kanji study are likely to overwhelm themselves, so the tool will provide a
recommended daily limit and small explanation why to help newcomers.

# Gamification

Gamification is reinforced by the UI. The user's landing page features a table
of statistics showing a kanji completion score per kanji group. The table looks
something like:

```
Progress

+-------+-----+--------+---------+-----+-----------+--------+
| Group | New | 6 hrs. | 12 hrs. | ... | Suspended |  Done  |
+-------+-----+--------+---------+-----+-----------+--------+
| 1     | 70  |      1 |       3 | ... |         2 | 2 (3%) |
| 2     |
| ...   |                      [...]
| 8.6   |
```

No score (completion amount) guarantees a user actually remembers any of the
material (because, for example, users can look up the correct answers at review
time, and there is no way for us to prevent this, or the user can override all
incorrect answers to be correct--see the _Review UI_ section). The measure of
completion is meant to keep users motivated and show them how close they are to
being finished. Whether the user puts in the work to learn Japanese or is just
optimizing for a perfect score is up to the user.

# Review UI

Review of a single item has the user enter two things at separate times: the
reading and the meaning. The order these are asked for is random.

The reading is entered in kana. We don't force our users to set up Japanese
input on their devices. Instead, we allow them to type in the English alphabet,
and we auto-convert the input to Japanese using
[WanaKana](https://github.com/wanikani/wanakana) as the user is typing.

The meaning is entered in English.

The review flow is as follows.

1. populate the review queue with all items available for review; items in the
   review queue track whether their readings and meanings are unanswered,
   correct, or incorrect
1. pick one item from the review queue and randomly select an unanswered
   component
1. present the kanji to the user and prompt for the selected component
1. the user enters their response and confirms it with the Enter key
1. the response is graded against the correct answer, and the component
   is marked correct or incorrect accordingly; the user is shown whether their
   answer was correct or incorrect; if the answer was incorrect, they are not
   immediately shown the correct answer
1. the user can perform various actions with the kanji
   1. the user can override the result with the `o` key; overriding toggles the
      correct/incorrect state of the component, and the UI reflects this change
      to the user
   1. the user can view kanji info with the `i` key; kanji info shows various
      information about the kanji being reviewed, such as the radical and then
      also the readings or meanings, depending on which is currently being asked
      for
   1. the user can suspend the kanji with the `s` key; suspending the kanji
      transitions the kanji to the suspended state and prevents it from being
      shown again in the current review session
1. when the user is satisfied with the result, the user can progress with the
   Enter key

# General App Implementation

The app will be a static site with no backend. It will be implemented in pure
JavaScript (no TypeScript), CSS, and HTML. It will have minimal dependencies,
prefering its own JavaScript and CSS over that from any library. It will not
use a host-side JavaScript engine such as Node nor any kind of package manager
nor bundler.

The app shall be usable on desktop and mobile.

Each page on the site shall show the same minimal banner featuring the site's
name (at this time, the site is called "材料"), left-aligned. Clicking the
text takes the user to the main page.

The main page shall show four controls: Learn, Review, Kanji and Radicals, and
Settings. Below those controls, the progress visualization (see _Gamification_)
shall be shown.

The Learn control takes the user to a page where the user selects the next
batch of kanji to learn. Candidate kanji have `0` (new) as their interval ID.
The user can select to learn the next batch in sequence, meaning the next batch
of unlearned kanji when sorting the kanji by the grouping described in _Learning
Order_. The batch size is described further in the explanation of the Settings
control. The user can also select to learn a custom batch. The user builds a
custom batch by selecting an arbitrary number of kanji from the entire list of
unlearned kanji.

After selecting a batch, the user is taken to a special form of the review UI.
This form presents kanji from the batch to the user one-by-one in the order the
kanji exist in the batch. There is no input element for the user to type into.
The user advances through the kanji by pressing Enter. When the user has
advanced through the entire batch, the user is taken to the normal review UI,
but only the batch selected is presented for "review," meaning the ordinary
review queue is kept separate from the learning batch. Unlike in ordinary
review, the user must successfully answer all review prompts correctly to
complete the review. Answering incorrectly simply keeps the item in the review
queue with the corresponding component being treated as unanswered.

If there are no candidate items to learn, the Learn control is greyed out.

The Review control shows how many items are available for review immediately.
Clicking the Review control takes the user to the review UI. If there are no
items available for immediate review, the control is greyed out.

The Kanji and Radicals control takes the user to a page listing all the jouyou
kanji and the kangxi radicals. The kanji are listed in their sorted learning
order. The list of items shows only the item's glyph, radical, meanings,
readings, and grade. Also shown is a reschedule control, one per item. The
reschedule control allows the user to move the item back into the new state
(interval ID 0) if the item is participating in scheduling or to toggle the
suspended state on the item. When toggling the suspended state off, the item
returns to its previously-assigned interval ID, which could even be the new
ID (0) if the item was previously in the new state.

Updates to scheduling are committed on-change to storage in IndedexDB.

Clicking a kanji glyph takes the user to a page dedicated to that kanji. That
page shows the kanji's full information. Clicking a kanji's radical takes the
user to a page dedicated to that radical. That page shows the radical's full
information.

Below the list of kanji, the kangxi radicals are listed in their official
listing order. Each item shows a glyph, a meaning, and the Japanese name of
the radical.

The Settings control takes the user to the settings page. The settings page
allows the user to configure all information necessary to synchronize with
GitHub (username, repo name, API key). The settings page provides two
synchronization controls, one to push local user state to GitHub and one to
fetch user state from GitHub and synchronize local user state with it.
The UI reports whether either operation was successful.

The settings page also provides an export control, allowing the user to export
their user state as JSON to a file on local disk.

The settings page also allows the user to configure the default learning batch
size (the one used when learning kanji sequentially). The user can pick a number
between 1 and the total number of jouyou kanji. The default is 5. The settings
page also allows the user to choose what to do when they get a review wrong. The
choices are to either move the item's interval down one level (with the lowest
being 6 hours, so the item stays in review scheduling) or to reset the interval
to 6 hours.

The settings page provides a Save control which saves all of the
content entered on the settings page to user storage except the API key. The
API key is never persisted anywhere. It is only stored in memory while the settings
page is loaded. While the API key is loaded in memory, it is viewable in the
inspector tools, but we assume only the owner of the API key is using the
settings page. We also assume narrowly-scoped rights on the API key--elsewhere
we will advise the end user on how to scope their API key and store it safely.
This is the cornerstone of the implementation's security model, not having to
worry about safely managing user secrets. This comes at a slight inconvenience
to the user but allows the implementation to avoid using a backend or proxy.

Finally, the Settings page features a control that allows the user to delete all
local user state and app data, including kanji, radicals, etc, from the backing
database.

The app will ship with JSON files containing the jouyou kanji and kangxi
radicals used in the app. We assume clients' devices will cache these files.

User state will be encoded in JSON. User state will be persisted on-device via
IndexedDB. For more persistent storage and the ability to synchronize state
across devices, the same JSON user state will also be persisted in a
user-provided remote git repo, transacting using a user-provided API key with
read and write rights on that repo. Initially the app will only support GitHub.

The app will use the GitHub REST API to fetch and push content to the remote
repo. Fetching involves just one file, user\_state.json, which is required to
live at the root of the repo. Once fetched, validation is performed on the data
and a synchronization operation is performed with the local contents in
IndexedDB. The synchronization operation updates the contents in IndexedDB if
the fetched user state is deemed to be newer than the info in IndexedDB. Pushing
involves preparing an updated user\_state.json and using the REST API to commit
the new contents to the remote repo.

For local development, it's sufficient to serve the app up with

```
python3 -m http.server
```

# Schemas

All data is represented in JSON. The schemas below outline the key names and
value types.

## Kanji

The kanji are stored as an array of `Kanji` objects. The schema for a `Kanji`
object is:

```
{
  "literal": string,
  "radical": integer,
  "onyomi": array[string],
  "kunyomi": array[string],
  "meanings": array[string],
  "frequency": optional[integer],
  "grade": integer
}
```

`radical` is an index into the radicals (see _Radicals_). It is 1-based, so
you must subtrace 1 from the `radical` value to create the index into the list
of radicals.

`frequency` may be `null`, indicating that the kanji has no assigned frequency.
Otherwise, it is a positive value starting at 0.

`grade` is one of `1, 2, 3, 4, 5, 6, 8`. Note that `7` is missing.

The array has no particular ordering.

## Radicals

The radicals are stored as an array of `Radical` objects. The schema for a
`Radical` object is:

```
{
  "glyph": string,
  "variants": array[string],
  "meanings": array[string],
  "number": integer
}
```

`number` is the official radical number in the kangxi listing. It starts at 1.

The array is ordered by kangxi radical number, starting with radical 1, then 2,
etc.

## Curriculum

The curriculum describes the learning material in each kanji group.

The curriculum is an object that holds a single instance of `KanjiCurriculum`.
The curriculum is structured this way to allow for additional learning material
to be added easily in the future.

```
{
  "kanji": KanjiCurriculum
}
```

A `KanjiCurriculum` object contains an array of kanji glyphs per group. Each
array is sorted by frequency, following _Learning Order_.

```
{
  "group_1": array[string],
  "group_2": array[string],
  "group_3": array[string],
  "group_4": array[string],
  "group_5": array[string],
  "group_6": array[string],
  "group_8_1": array[string],
  "group_8_2": array[string],
  "group_8_3": array[string],
  "group_8_4": array[string],
  "group_8_5": array[string],
  "group_8_6": array[string],
}
```

## User State

This describes the schema of user\_state.json which lives in a remote
repository. It is a single instance of a `UserState` object.

```
{
  last_updated: date,
  repo_username: string,
  repo_name: string,
  default_batch_size: integer,
  kanji: map[string, KanjiState]
}
```

`last_updated` is an ISO 8601-formatted string representing the last time the
instance was mutated.

`kanji` maps a kanji glyph to a `KanjiState` object. `KanjiState` has the
following schema:

```
{
  "interval_id": integer,
  "previous_interval_id": optional[integer],
  "last_reviewed": optional[date],
  "available_at": optional[date]
}
```

`interval_id` holds an Interval ID as a value. See _SRS_.

`previous_interval_id` holds what the `interval_id` was if the user transitions
the corresponding kanji to the suspended state. When exiting the suspended
state, `interval_id` will take the value of `previous_interval_id`.
`previous_interval_id` can be `null` if the user never suspended the
corresponding item.

`last_reviewed` is an ISO 8601-formatted string representing the last time the
item was reviewed by the user. It can be `null` if the item has never been
reviewed. A review is when the user accepts the correct/incorrect judgment of
their answer for both meaning and reading during review (see _Review UI_).

`available_at` is an ISO 8601-formatted string representing the time at and
after which the item is next available for review. It can be `null` if the item
is not participating in review scheduling.

# Unimplemented Ideas

1. Sprint: Answer as many items correctly as possible in a fixed time limit.
1. Marathon: Review all kanji. Perhaps the entire set. Perhaps all kanji that
   you have started learning. Have various modes: stop on first incorrect answer
   or keep going and get a correctness score at the end. Maybe no overriding
   allowed. Maybe a configurable number of how many times you can get an item
   wrong before being forced to stop.
1. Dailies: A review of a random subset of all kanji that you have started
   learning.
