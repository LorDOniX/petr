
#include "Shapes.inc"
#include "Shapes2.inc"

#declare Model = union {
    object { Dodecahedron }

    scale <7, 7, 7>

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
