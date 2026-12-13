
#include "Shapes.inc"
#include "Shapes2.inc"

#declare Model = union {
    object { Icosahedron }

    scale <8, 8, 8>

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
