// Shared by the app and the local file server (server/files-api.ts).

// Reserved words of Verilog and SystemVerilog (IEEE 1800-2017). Both count for
// .v files too, because the Makefile compiles them as SystemVerilog.
const keywords = new Set(
  `accept_on alias always always_comb always_ff always_latch and assert assign
  assume automatic before begin bind bins binsof bit break buf bufif0 bufif1
  byte case casex casez cell chandle checker class clocking cmos config const
  constraint context continue cover covergroup coverpoint cross deassign default
  defparam design disable dist do edge else end endcase endchecker endclass
  endclocking endconfig endfunction endgenerate endgroup endinterface endmodule
  endpackage endprimitive endprogram endproperty endspecify endsequence endtable
  endtask enum event eventually expect export extends extern final first_match
  for force foreach forever fork forkjoin function generate genvar global highz0
  highz1 if iff ifnone ignore_bins illegal_bins implements implies import incdir
  include initial inout input inside instance int integer interconnect interface
  intersect join join_any join_none large let liblist library local localparam
  logic longint macromodule matches medium modport module nand negedge nettype
  new nexttime nmos nor noshowcancelled not notif0 notif1 null or output package
  packed parameter pmos posedge primitive priority program property protected
  pull0 pull1 pulldown pullup pulsestyle_ondetect pulsestyle_onevent pure rand
  randc randcase randsequence rcmos real realtime ref reg reject_on release
  repeat restrict return rnmos rpmos rtran rtranif0 rtranif1 s_always
  s_eventually s_nexttime s_until s_until_with scalared sequence shortint
  shortreal showcancelled signed small soft solve specify specparam static string
  strong strong0 strong1 struct super supply0 supply1 sync_accept_on
  sync_reject_on table tagged task this throughout time timeprecision timeunit
  tran tranif0 tranif1 tri tri0 tri1 triand trior trireg type typedef union
  unique unique0 unsigned until until_with untyped use uwire var vectored virtual
  void wait wait_order wand weak weak0 weak1 while wildcard wire with within wor
  xnor xor`.split(/\s+/)
)

export const isKeyword = (word: string) => keywords.has(word)

// "adder.v" -> "adder". Undefined for files that don't hold a module.
export function moduleName(fileName: string) {
  return /^(.*)\.s?v$/i.exec(fileName)?.[1]
}

// A name without an extension becomes a Verilog file.
export function withExtension(fileName: string) {
  return fileName.includes(".") ? fileName : `${fileName}.v`
}

// The module is named after its file, so the file name must suit both.
export function moduleNameError(name: string) {
  if (!/^[a-z_][a-z0-9_]*$/i.test(name)) {
    return "A Verilog file name must start with a letter or _, and have only letters, numbers and _."
  }
  if (keywords.has(name)) {
    return `"${name}" is a Verilog keyword. Choose another name.`
  }
}
