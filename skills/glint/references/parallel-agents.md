# Agents: splitting a film across parallel subagents

A 30-40 s list film with 15 items is too much for one agent in one run: its context fills up
with code, logs and images, it slows down, and it stops halfway. Split the work into short
stages with fresh agents, and run independent parts in parallel, each agent owning its own files.

This works in Claude Code (subagents through the Agent tool, run in the background) and in
Codex (one `codex exec` session or one new thread per stage, each given its task file).
The method is the same: you, the lead, hold the overview; agents get short tasks.

## The lead's job

- You own the brief, the decisions and the review. Agents own files.
- Each agent gets a SHORT, self-contained task file: goal, exact files it may touch, exact
  commands, what "done" means, what to report. Never "read all the logs first".
- One stage = one fresh agent. Do not keep an agent alive across stages; its context grows
  with every step and every image.
- If an agent passes about 150k tokens of context or about 80 steps, end it and continue with
  a fresh agent plus a 20-line handoff note.
- Look at small contact sheets yourself; ask agents for sheets, not for many full-size images.
- Long renders run in the background. Nobody polls them with big outputs.

## Stage plan for a LIST film

```
1. BRIEF      lead        brief.md, items.json, film.json (format, length, music)
2. PILOT      1 agent     look still, engine of the hero object, whole timeline,
                          3 finished item faces (the quality bar), rough WOW + END,
                          clearance check = 0, stills sheet
   -> lead reviews the pilot stills and preview (one round)
3. BUILD      parallel    A: faces 2..8      (only its own face files)
                          B: faces 9..15     (only its own face files)
                          C: world polish    (in a COPY of the project folder)
4. MERGE      1 agent     merges C's changes into the main folder, all faces in,
                          clearance check, draft preview + sheets
   -> lead watches the draft at phone size, writes ONE fix list
5. FIX+FINAL  1 agent     fixes with timing locked, then final + encode (GPU, background)
   SOUND      1 agent     in parallel: events -> sound -> sound check (CPU only)
6. MUX+CHECK  lead        mux, check, watch the final once
```

For a HERO / LAUNCH film without items: PILOT (look + hero + timeline) -> one or two
parallel agents on separate sections or on world vs hero -> MERGE/draft -> FIX+FINAL || SOUND.

## Owned files (how parallel agents never collide)

- One file per item: `faces/f_01.js`, `faces/f_02.js`, ... An agent edits ONLY the files on
  its list.
- The engine, the timeline, `film.json`, `items.json` and the world code are read-only for
  face agents. If a face agent needs a helper, it puts it in its own file.
- Each face agent tests on its own copy of the page (for example `fa.html`, `fb.html`) so it
  never breaks the shared `film.html` the others use.
- The world agent works in a COPY of the project folder (`<film>_world/`, without bulky
  `out/` files) so its rebuilds never disturb the face agents. It lists every changed file
  in its status file; the merge agent copies those changes back.
- The Glint CLI starts its local server on a free port, so parallel agents do not clash on
  ports. Still: one GPU render at a time per agent, close every browser you open, stop only
  processes you started (by id).

## The pilot is the quality bar

- The pilot delivers 3 finished faces of different kinds (for example one canvas-only, one
  with a 3D relief, one big-moment card). Once you approve them, the face agents copy their
  level of finish.
- A per-item framing table (angle, height, arrival kind) is written in the pilot, not in a
  later fix round. Otherwise every rest comes out with the same frontal framing.
- If the first build of a big film stops halfway, split it: 1A look still + framework,
  1B items 2-8, 1C items 9-15, 1D camera, WOW, END, stills.

## Task file template (keep it under 25 lines)

```markdown
# <film> stage <X>: <one-line goal>
Work only in: <folder>. Touch only: <files>. Do not edit: <files>.
Read: brief.md, KIT.md (face contract), <pilot sheet>. Look at: <qa images>.
Do, in order:
1. ...
2. ...
Bar: <3-5 concrete quality notes from the lead>.
Checks: <commands that must pass, e.g. clearance check contacts 0, stills sheet>.
Deliver: <files>, qa/<sheet>.jpg, STATUS_<X>.md (last line DONE or PAUSED: <reason>).
Rules: no downloads, no browsing, no nested agents, stop only your own processes.
Final reply <= 8 lines.
```

Write the bar as specific notes per item, not "make it beautiful":
"04: ginger cat doodle on a round cushion, yawns, curls up, tail swish; ink line + flat
watercolour on a rich teal ground."

## Launching a stage

Claude Code: spawn a background subagent whose whole prompt is
"Read `<work>/STAGE_F_A.md` and follow it exactly. Final message <= 8 lines."
Launch independent stages in the same message so they run at the same time. You are
notified when each one finishes; do not poll.

Codex: run one session per stage from the project folder, for example
`codex exec "Read STAGE_F_A.md and follow it exactly. Final message <= 8 lines."`
in its own terminal, or open a new thread per stage. Each session reads only its task file.

In both: the task file holds everything the agent needs. If you find yourself explaining
more in the prompt, put it in the task file instead, so a resumed agent gets it too.

## Status files

- Each agent keeps `STATUS_<AGENT>.md` in the work folder: a short log, newest at the top,
  last line `DONE` or `PAUSED: <reason>`.
- The lead keeps a journal (`JOURNAL.md`): which agents run, on what, what is approved,
  what is next. After any interruption, resume from the journal, in its order.

## Usage limits

- Agents check their usage; at about 90 % of the current usage window they write
  `PAUSED: usage limit, left: <what>` and stop cleanly (no half-written files).
- To resume: start a fresh agent on the same task file plus the status file. Do not re-run
  finished steps.
- Note: in some hosts a subagent's usage readout shows the parent's numbers. If an agent
  pauses early for no reason, check the real usage yourself.

## Renders and the GPU

- One final render on the GPU at a time is fastest. Two finals in parallel each take about
  twice as long; run them overnight or as the last step.
- Lighter GPU work (stills, previews) can run while another agent's final renders, but it
  slows both.
- Sound is CPU only: it runs in parallel with the final render.
- `glint.py final` writes resumable chunks. After a crash or power cut, run it again; it
  continues from the last finished chunk.
- An agent may end its turn while its own background render still runs. Do not assume it
  failed or finished: check the process and wait for the output file, then verify it
  yourself (`glint.py check`).
- Keep final chunks until the film is accepted (patch re-renders reuse them), then delete.

## Fixing a weak item late

Give it to one fresh agent with a narrow brief: the item number, what is wrong at what
time, what the fixed version looks like, the files it owns. Two weak items fixed this way
took minutes, not a new round.

## Safety rules for every agent

- Work only in the assigned folder; never touch other projects.
- No downloads, no browsing, no installs unless the lead says so; everything is generated.
- No nested agents.
- Stop only processes you started, by id.
- Heavy files (chunks, frames) go to the render folder given in the task.

## Check before you move on

- [ ] Every stage has its own short task file and a fresh agent.
- [ ] Parallel agents own disjoint files; the world agent works in a copy folder.
- [ ] The pilot's 3 faces and framing table are approved before the face agents start.
- [ ] Status files end in DONE or PAUSED; the lead's journal is current.
- [ ] Final render and sound run in parallel; the lead muxes, checks and watches the result.
