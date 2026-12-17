// Clock and reset generator, for simulation only: it can't be synthesized.
//
// `cycle` counts the posedges of `clk`: 0 before the first one, then 1, 2, ...
// The reset is on from cycle RST_START until cycle RST_END, so with 0 and 10 the
// simulation starts in reset and cycle 10 is the first one without it. `rst` and
// `rst_n` are synchronous: they only change at a posedge, just after it.
`timescale 1ns / 1ps

module clk_rst_gen #(
    parameter real    FREQ_MHZ  = 100.0,
    parameter integer RST_START = 0,
    parameter integer RST_END   = 10
) (
    output reg        clk,
    output reg        rst,    // active high
    output reg        rst_n,  // active low
    output reg [31:0] cycle
);

    localparam real HALF_PERIOD = 500.0 / FREQ_MHZ;  // ns

    // Modules that don't exist, so that a wrong value gives a readable error.
    generate
        if (FREQ_MHZ <= 0.0)
            FREQ_MHZ_must_be_more_than_0 error ();
        if (FREQ_MHZ > 100000.0)
            FREQ_MHZ_must_be_at_most_100000 error ();
        if (RST_START < 0 || RST_END < RST_START)
            RST_END_must_not_be_before_RST_START error ();
    endgenerate

    wire [31:0] next = cycle + 1;

    initial begin
        clk   = 1'b0;
        cycle = 32'd0;
        rst   = RST_START == 0 && RST_END > 0;
        rst_n = !(RST_START == 0 && RST_END > 0);
    end

    always #(HALF_PERIOD) clk = ~clk;

    always @(posedge clk) begin
        cycle <= next;
        rst   <= next >= RST_START && next < RST_END;
        rst_n <= !(next >= RST_START && next < RST_END);
    end

endmodule
