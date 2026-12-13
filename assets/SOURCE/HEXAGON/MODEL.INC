
#include "Shapes.inc"
#include "Shapes2.inc"

#declare Model = union {
    object { Hexagon rotate 90*z }

    scale <7.5, 6, 7.5>

    texture {
        pigment { MainColor }
        finish {
            phong 0.3
            phong_size 1
            ambient 0.1
            diffuse 1
        }
    }
}
