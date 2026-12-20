// Shared by the app and server/vivado.ts. The script that makes a Vivado project out
// of the files of a project.

export const VIVADO_SCRIPT = "scripts/vivado_project.tcl"
export const VIVADO_MARK = "# Made with Export to Vivado"

export type VivadoSettings = {
  part: string
  top: string
  simTop: string // empty without a testbench
}

export type TopModule = {
  name: string
  file: string
  uses: number // the project's modules inside it
}

export type VivadoInfo = {
  settings: Partial<VivadoSettings> // of the script that's there, or found
  tops: TopModule[] // not used by another module in rtl, the largest first
  testbenches: string[]
  constraints: string[]
  program: string // the path of Vivado, empty when it isn't found
}

export const partError = (part: string) =>
  /^x[a-z][a-z0-9]+[a-z0-9-]*$/i.test(part)
    ? undefined
    : "Use the full part, for example xc7a35tcpg236-1."

// What a Vivado project can be named.
export const vivadoName = (folder: string) =>
  folder.replace(/\W+/g, "_").replace(/^(?=\d|$)/, "project_")

const quote = (text: string) =>
  /^[\w./+-]+$/.test(text) ? text : `'${text.replaceAll("'", `'\\''`)}'`

export const vivadoCommand = (root: string, program: string) =>
  `cd ${quote(root)} && ${quote(program || "vivado")} -nolog -nojournal -source ${VIVADO_SCRIPT}`

export function vivadoScript(
  name: string,
  { part, top, simTop }: VivadoSettings
) {
  return `${VIVADO_MARK}. Exporting again replaces this file.
#
# Makes the Vivado project vivado/pvc/${name}.xpr, or brings it up to date:
#   vivado -source ${VIVADO_SCRIPT}
# The files stay where they are, the project only refers to them. Settings that you
# change in Vivado are kept, except for the part and the top modules below.

set NAME ${name}
set PART ${part}
set TOP ${top}
set SIM_TOP {${simTop}}

set ROOT [file normalize [file join [file dirname [info script]] ..]]
set DIR $ROOT/vivado/pvc

# The files in a folder and the folders in it.
proc pvc_find {folder patterns} {
    set found {}
    foreach pattern $patterns {
        lappend found {*}[glob -nocomplain -directory $folder -type f $pattern]
    }
    foreach sub [glob -nocomplain -directory $folder -type d *] {
        lappend found {*}[pvc_find $sub $patterns]
    }
    return [lsort $found]
}

# Adds what is new, and removes what was deleted from the project's folder.
proc pvc_sync {fileset files} {
    set known [get_files -quiet -of_objects [get_filesets $fileset]]
    set new {}
    foreach file $files {
        if {$file ni $known} { lappend new $file }
    }
    if {[llength $new]} {
        add_files -quiet -norecurse -fileset $fileset $new
    }
    set gone 0
    foreach file $known {
        if {[string first $::ROOT/ $file] == 0 && ![file exists $file]} {
            remove_files -quiet -fileset $fileset $file
            incr gone
        }
    }
    puts "$fileset: [llength $files] files, [llength $new] added, $gone removed"
}

if {![llength [get_parts -quiet $PART]]} {
    error "The part $PART isn't installed in this Vivado."
}

# The project itself can be made again at any time, so git can skip it.
file mkdir $DIR
if {![file exists $DIR/.gitignore]} {
    set out [open $DIR/.gitignore w]
    puts $out "*"
    close $out
}

set current [current_project -quiet]
if {$current ne "" && [file normalize [get_property directory $current]] ne $DIR} {
    error "Another project is open. Close it first (File > Project > Close)."
}
if {$current eq ""} {
    if {[file exists $DIR/$NAME.xpr]} {
        open_project $DIR/$NAME.xpr
    } else {
        create_project $NAME $DIR -part $PART
    }
}
if {[get_property part [current_project]] ne $PART} {
    set_property part $PART [current_project]
}

pvc_sync sources_1 [concat \\
    [pvc_find $ROOT/rtl {*.v *.sv *.vh *.svh}] \\
    [pvc_find $ROOT/memory/rtl {*.v *.sv *.vh *.svh *.mem}]]
pvc_sync sim_1 [concat \\
    [pvc_find $ROOT/tb {*.v *.sv *.vh *.svh}] \\
    [pvc_find $ROOT/memory/tb {*.mem}]]
pvc_sync constrs_1 [pvc_find $ROOT/constraints {*.xdc}]

# Where \`include looks.
set folders {}
foreach header [concat \\
    [pvc_find $ROOT/rtl {*.vh *.svh}] \\
    [pvc_find $ROOT/memory/rtl {*.vh *.svh}] \\
    [pvc_find $ROOT/tb {*.vh *.svh}]] {
    lappend folders [file dirname $header]
}
set folders [lsort -unique $folders]
set_property include_dirs $folders [get_filesets sources_1]
set_property include_dirs $folders [get_filesets sim_1]

# Vivado synthesizes and simulates in folders of its own. With this link to memory,
# $readmemh("memory/rtl/...") finds its file there too.
set LINK $DIR/link_memory.tcl
set out [open $LINK w]
puts $out "if {!\\[file exists memory\\]} {"
puts $out "    file delete memory"
puts $out "    file link -symbolic memory [list $ROOT/memory]"
puts $out "}"
close $out
set known [get_files -quiet -of_objects [get_filesets utils_1]]
if {$LINK ni $known} { add_files -quiet -norecurse -fileset utils_1 $LINK }
set_property STEPS.SYNTH_DESIGN.TCL.PRE $LINK [get_runs synth_1]
set_property -name {xsim.compile.tcl.pre} -value $LINK -objects [get_filesets sim_1]

set_property top $TOP [get_filesets sources_1]
if {$SIM_TOP ne ""} {
    set_property top $SIM_TOP [get_filesets sim_1]
}
update_compile_order -fileset sources_1
update_compile_order -fileset sim_1

puts "Ready: $DIR/$NAME.xpr with $TOP as top. Continue with Run Synthesis."
`
}
