# personal-verilog-carier

A personal web app for the front end of IC design in Verilog: edit RTL, generate
memories, connect modules, simulate them, follow signals and take the project to
Vivado. It runs on your own computer and works with the files of your projects
directly on disk.

## Features

- **Projects**: a folder with `rtl`, `tb` and `memory`, a code editor, and
  checkpoints of what changed. Existing files are copied in, never moved. The
  editor suggests signals and the constants of header files (`.vh`), which can be
  included in every module at once.
- **Open Existing Project**: a folder made in the app or with an `rtl` folder opens
  as it is. Any other one, such as a Vivado project, is copied into a new project:
  its sources, testbenches, headers, memory files and `.xdc`, also the ones that the
  `.xpr` uses from other folders. The original folder stays as it is.
- **Memory Generator**: `.mem` files from patterns and formulas, with a report.
- **Flow Generator**: connect modules on a canvas, run the design and look at the
  result as waves or as a table per clock cycle.
- **Testbench**: Stimulus modules for `tb` (`sim_trig_…`), a canvas that connects
  them to the design and becomes `tb/<name>.v`, and Summon in the editor, which adds
  `spi_burst` as `uut_sb`.
- **Stimulus**: inputs get constants, counters, lists, random values, pulses or the
  words of a `.mem` file, with valid and ready. They start at a cycle or when a signal
  changes, like a state that becomes 2, and can pause.
- **Behavior Inspector**: simulate one module with such a stimulus and see all of its
  internal signals. Double-click a signal to see where its value comes from in the code.
- **Waves**: search, pin, group and reorder signals, jump to the next change, and
  measure cycles between two markers.
- **Export CSV**: the values of a simulation, on the Wave and Table pages. A row per
  cycle or per change, for the signals and cycles that you choose.
- **Snapshot**: pictures of every project as PNG or SVG, for a document:
  block diagrams, flow designs, waveforms, state machines and the hierarchy of the
  modules. The last three are drawn from the code. A flow design shows a module with
  submodules as blocks and the signals between them. It is read only: the blocks and
  the lines can be moved for the picture, the code stays as it is.
  Its sidebar has the kind of picture on the left, and the project and its modules
  next to it.
- **Export to Vivado**: writes `scripts/vivado_project.tcl`, which makes a Vivado
  project in `vivado/pvc` with the sources, testbenches, memory files and constraints.
  The files stay where they are, and running it again adds the new ones.
- **Notes**: notes next to the code, with a list per project that becomes
  `NOTES/README.md` and `NOTES/NOTES.pdf`.
- **Home**: warnings and other notes of all ongoing projects.

## Getting started

You need:

- [Node.js](https://nodejs.org) 22.12 or newer
- [Icarus Verilog](https://steveicarus.github.io/iverilog/) (`iverilog` and `vvp`),
  only for checking and simulating
- Chrome, Chromium or Edge, only for the PDF of the notes
- Vivado, only for running the exported script

```sh
npm install
npm start
```

Then open http://localhost:5173.

### As an app

It's a PWA: choose **Install** in the address bar of Chrome or Edge to give it its
own window and icon. The server still has to run, because it's what reads your files
and simulates. Without it the app opens, but can't show your projects' files.

`npm start` and `npm run dev` use the same port, so run one of them at a time. `PORT`
changes it: `PORT=3000 npm start`. Every address has its own list of projects.

### Commands

| Command           | What it does                           |
| ----------------- | -------------------------------------- |
| `npm start`       | Builds the app and runs it             |
| `npm run dev`     | Runs it for development, without build |
| `npm run build`   | Checks the types and builds to `dist/` |
| `npm run preview` | Runs the last build                    |
| `npm run lint`    | Runs ESLint                            |

The file server reads and writes files on your computer, so it only answers
requests from the same computer. Don't put it on a public host.

### Start at login (Linux)

With a systemd service the server is always on, so that the installed app opens with
just a click. Save this as `~/.config/systemd/user/verilog-carier.service`, with your
own folders (`which node` shows the one of Node.js):

```ini
[Unit]
Description=Personal Verilog Carier
StartLimitIntervalSec=300
StartLimitBurst=3

[Service]
WorkingDirectory=/path/to/personal-verilog-carier
Environment=PATH=/path/to/node/bin:/usr/local/bin:/usr/bin:/bin
Environment=PORT=80
# When the build fails, the last one that worked is used.
ExecStartPre=-/path/to/node/bin/npm run build
ExecStart=/path/to/node/bin/node node_modules/vite/bin/vite.js preview
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
```

Port 80 keeps the port out of the address, but Linux reserves it for root. This allows
it for every program of every user on this computer:

```sh
echo 'net.ipv4.ip_unprivileged_port_start=80' | sudo tee /etc/sysctl.d/90-verilog-carier.conf
sudo sysctl -p /etc/sysctl.d/90-verilog-carier.conf
```

Without it, leave out `PORT=80` and use port 5173. Turn the service on once:

```sh
systemctl --user daemon-reload
systemctl --user enable --now verilog-carier
```

The app is then at http://ach.pvc.localhost, about 15 seconds after logging in.

| To                                   | Run                                             |
| ------------------------------------ | ----------------------------------------------- |
| See changes in the code              | `systemctl --user restart verilog-carier`       |
| Stop it                              | `systemctl --user stop verilog-carier`          |
| Start it again                       | `systemctl --user start verilog-carier`         |
| Check if it's running                | `systemctl --user status verilog-carier`        |
| Read the log when something is wrong | `journalctl --user -u verilog-carier -n 50`     |
| Not start at login anymore           | `systemctl --user disable --now verilog-carier` |

`npm run dev` can run next to it, at http://localhost:5173. `npm start`
can't: stop the service first.

## Structure

```
├── server/           File server (a Vite plugin) and simulation
│   └── library/      Verilog that comes with the app
└── src/
    ├── pages/        One file per page, see router.tsx
    ├── layouts/      Sidebar and header around the pages
    ├── components/   Per feature, see below
    │   ├── app/      Navigation, themes, adding projects
    │   ├── common/   Used by several features
    │   └── ui/       shadcn/ui
    ├── lib/          Logic and stores, per feature
    └── hooks/
```

`components/` and `lib/` use the same names for a feature: `project`, `memory`,
`flow`, `testbench`, `behavior`, `waves`, `capture`, `notes` and `overview` (all projects).

## Where your data is

The list of projects and the theme are in the browser's local storage. Everything
else is in the folder of the project itself, not in this repository:

| Folder        | Contents                                    |
| ------------- | ------------------------------------------- |
| `rtl`, `tb`   | Verilog sources and testbenches             |
| `memory`      | Generated memory files                      |
| `constraints` | Your `.xdc` files, for Vivado               |
| `flow`        | Designs and runs of the Flow Generator      |
| `behavior`    | Setups and runs of the Behavior Inspector   |
| `notes`       | Notes next to the code, one file per source |
| `NOTES`       | The README and PDF made from the notes      |
| `scripts`     | `vivado_project.tcl`                        |
| `vivado/pvc`  | The Vivado project that the script makes    |
| `.chkpt`      | Checkpoints                                 |
