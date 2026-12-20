import { moduleName } from "../src/lib/project/verilog.ts"

const timescale = "`timescale 1ns / 1ps\n\n"

// What a file created in the app starts with. Headers (.vh, .svh) stay empty:
// they can be included inside a module, where `timescale isn't allowed.
export function newFileContent(name: string) {
  const module = moduleName(name)
  return module ? `${timescale}module ${module} ();\nendmodule\n` : ""
}

// What a new project root is filled with.
export const templateFolders = [
  "rtl",
  "tb",
  "memory",
  "memory/rtl",
  "memory/tb",
  "scripts",
]

export function templateFiles(projectName: string): Record<string, string> {
  return {
    "scripts/synth.tcl": `# Synthesis script. Add the commands for your synthesis tool here.
`,
    Makefile: `# Runs a testbench from tb/ with Icarus Verilog:
#   make sim TB=adder_tb

RTL := $(shell find rtl memory/rtl -name '*.v')
# The folders with header files (.vh), for \`include
HEADERS := $(addprefix -I,$(sort $(dir $(shell find rtl tb -name '*.vh' -o -name '*.svh'))))

.PHONY: sim
sim:
	$(if $(TB),,$(error Choose a testbench, for example: make sim TB=adder_tb))
	mkdir -p build
	iverilog -g2012 $(HEADERS) -y tb -s $(TB) -o build/$(TB).vvp $(RTL) tb/$(TB).v
	vvp build/$(TB).vvp
`,
    "README.md": `# ${projectName}

- \`rtl/\`: design sources
- \`tb/\`: testbenches
- \`memory/\`: generated memories
- \`scripts/\`: tool scripts

Run a testbench from \`tb/\` with \`make sim TB=adder_tb\` (needs Icarus Verilog).
`,
  }
}
