
#include "colors.inc"

global_settings {
    assumed_gamma 2.2
    hf_gray_16
}

camera {
    location <0, 0, -1>
    up <0, 1, 0>
    right <1, 0, 0>
    look_at 0
    orthographic
}

#declare Field = box { <-0.5, -0.5, -0.01> <0.5, 0.5, 0.01>
    pigment {
        wrinkles
        color_map {
            [0 0.3*White]
            [1 White]
        }
        scale 0.06
        translate <2.05, 1.72, 0>
    }
    scale 1/3
}

object { Field translate <-1/3, 1/3, 0> }
object { Field translate <   0, 1/3, 0> }
object { Field translate < 1/3, 1/3, 0> }
object { Field translate <-1/3,   0, 0> }
object { Field translate <   0,   0, 0> }
object { Field translate < 1/3,   0, 0> }
object { Field translate <-1/3,-1/3, 0> }
object { Field translate <   0,-1/3, 0> }
object { Field translate < 1/3,-1/3, 0> }

light_source { <0, 20, -100> color White }
