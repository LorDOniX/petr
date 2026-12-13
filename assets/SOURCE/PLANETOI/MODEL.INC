
#declare Crater = difference {
    cone { <0, -0.5, 0>, 1.4, <0, 0.2, 0>, 0.8 }
    sphere { <0, 0.2, 0>, 0.66 }
}

#declare Model = union {
    difference {
        sphere { <0, 0, 0>, 8.7 }

        sphere { <0, 0, 0>, 2.5 translate 8.8*y rotate <-45,  30,   0> }

        sphere { <0, 0, 0>, 2 translate 8.8*y rotate <  13,   0,   0> }
        sphere { <0, 0, 0>, 2 translate 8.8*y rotate <  60,  40,   0> }
        sphere { <0, 0, 0>, 2 translate 8.8*y rotate < -85, -55,   0> }
        sphere { <0, 0, 0>, 2 translate 8.8*y rotate <-105,  10,   0> }
        sphere { <0, 0, 0>, 2 translate 8.8*y rotate <-160,   0,   0> }
        sphere { <0, 0, 0>, 2 translate 8.8*y rotate <  50, -20,   0> }
        sphere { <0, 0, 0>, 2 translate 8.8*y rotate < 110,  35,   0> }

        sphere { <0, 0, 0>, 1.5 translate 8.8*y rotate <  35,  70,   0> }
        sphere { <0, 0, 0>, 1.5 translate 8.8*y rotate <  85, -70,   0> }
        sphere { <0, 0, 0>, 1.5 translate 8.8*y rotate < 105, -50,   0> }
        sphere { <0, 0, 0>, 1.5 translate 8.8*y rotate <  94,   0,   0> }
        sphere { <0, 0, 0>, 1.5 translate 8.8*y rotate < -45, -40,   0> }
        sphere { <0, 0, 0>, 1.5 translate 8.8*y rotate < -82, -10,   0> }
        sphere { <0, 0, 0>, 1.5 translate 8.8*y rotate < -87,  53,   0> }
        sphere { <0, 0, 0>, 1.5 translate 8.8*y rotate < -90,-105,   0> }
        sphere { <0, 0, 0>, 1.5 translate 8.8*y rotate <-135,  84,   0> }
        sphere { <0, 0, 0>, 1.5 translate 8.8*y rotate <-130, -50,   0> }

        sphere { <0, 0, 0>, 1 translate 8.8*y rotate <  45, -75,  0> }
        sphere { <0, 0, 0>, 1 translate 8.8*y rotate < -60, -10,  0> }
        sphere { <0, 0, 0>, 1 translate 8.8*y rotate <-100, -30,  0> }
        sphere { <0, 0, 0>, 1 translate 8.8*y rotate < -80,  30,  0> }
        sphere { <0, 0, 0>, 1 translate 8.8*y rotate < -25, -15,  0> }
        sphere { <0, 0, 0>, 1 translate 8.8*y rotate < -45, -85,  0> }
        sphere { <0, 0, 0>, 1 translate 8.8*y rotate < -65, -95,  0> }
        sphere { <0, 0, 0>, 1 translate 8.8*y rotate <  63, -85,  0> }
        sphere { <0, 0, 0>, 1 translate 8.8*y rotate <  88, -98,  0> }
        sphere { <0, 0, 0>, 1 translate 8.8*y rotate <  28,  10,  0> }
        sphere { <0, 0, 0>, 1 translate 8.8*y rotate <  30, -40,  0> }
        sphere { <0, 0, 0>, 1 translate 8.8*y rotate <  70,   8,  0> }
        sphere { <0, 0, 0>, 1 translate 8.8*y rotate <  80, -44,  0> }
        sphere { <0, 0, 0>, 1 translate 8.8*y rotate < 100, -23,  0> }
        sphere { <0, 0, 0>, 1 translate 8.8*y rotate < 170, -20,  0> }
        sphere { <0, 0, 0>, 1 translate 8.8*y rotate < 160,  90,  0> }
        sphere { <0, 0, 0>, 1 translate 8.8*y rotate < 130, 170,  0> }
        sphere { <0, 0, 0>, 1 translate 8.8*y rotate < 114,-120,  0> }
        sphere { <0, 0, 0>, 1 translate 8.8*y rotate < 132,-140,  0> }
    }

    object { Crater scale 2.5 translate 8.8*y rotate <-45,  30,   0> }

    object { Crater scale 2 translate 8.8*y rotate <  13,   0,   0> }
    object { Crater scale 2 translate 8.8*y rotate <  60,  40,   0> }
    object { Crater scale 2 translate 8.8*y rotate < -85, -55,   0> }
    object { Crater scale 2 translate 8.8*y rotate <-105,  10,   0> }
    object { Crater scale 2 translate 8.8*y rotate <-160,   0,   0> }
    object { Crater scale 2 translate 8.8*y rotate <  50, -20,   0> }
    object { Crater scale 2 translate 8.8*y rotate < 110,  35,   0> }

    object { Crater scale 1.5 translate 8.8*y rotate <  35,  70,   0> }
    object { Crater scale 1.5 translate 8.8*y rotate <  85, -70,   0> }
    object { Crater scale 1.5 translate 8.8*y rotate < 105, -50,   0> }
    object { Crater scale 1.5 translate 8.8*y rotate <  94,   0,   0> }
    object { Crater scale 1.5 translate 8.8*y rotate < -45, -40,   0> }
    object { Crater scale 1.5 translate 8.8*y rotate < -82, -10,   0> }
    object { Crater scale 1.5 translate 8.8*y rotate < -87,  53,   0> }
    object { Crater scale 1.5 translate 8.8*y rotate < -90,-105,   0> }
    object { Crater scale 1.5 translate 8.8*y rotate <-135,  84,   0> }
    object { Crater scale 1.5 translate 8.8*y rotate <-130, -50,   0> }

    object { Crater scale 1 translate 8.8*y rotate <  45, -75,  0> }
    object { Crater scale 1 translate 8.8*y rotate < -60, -10,  0> }
    object { Crater scale 1 translate 8.8*y rotate <-100, -30,  0> }
    object { Crater scale 1 translate 8.8*y rotate < -80,  30,  0> }
    object { Crater scale 1 translate 8.8*y rotate < -25, -15,  0> }
    object { Crater scale 1 translate 8.8*y rotate < -45, -85,  0> }
    object { Crater scale 1 translate 8.8*y rotate < -65, -95,  0> }
    object { Crater scale 1 translate 8.8*y rotate <  63, -85,  0> }
    object { Crater scale 1 translate 8.8*y rotate <  88, -98,  0> }
    object { Crater scale 1 translate 8.8*y rotate <  28,  10,  0> }
    object { Crater scale 1 translate 8.8*y rotate <  30, -40,  0> }
    object { Crater scale 1 translate 8.8*y rotate <  70,   8,  0> }
    object { Crater scale 1 translate 8.8*y rotate <  80, -44,  0> }
    object { Crater scale 1 translate 8.8*y rotate < 100, -23,  0> }
    object { Crater scale 1 translate 8.8*y rotate < 170, -20,  0> }
    object { Crater scale 1 translate 8.8*y rotate < 160,  90,  0> }
    object { Crater scale 1 translate 8.8*y rotate < 130, 170,  0> }
    object { Crater scale 1 translate 8.8*y rotate < 114,-120,  0> }
    object { Crater scale 1 translate 8.8*y rotate < 132,-140,  0> }

#if (Shadow < 0.5)
    texture {
        pigment {
            granite
            color_map { [0.0 color Black] [0.2 color MainColor] }
            scale 4
        }

        finish {
            phong 0.3
            phong_size 1
            ambient 0.1
            diffuse 1
        }
        
        normal {
            bumps 0.5
            scale 0.6
        }
    }
#end
}
