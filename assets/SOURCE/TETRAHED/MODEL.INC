
#include "Shapes.inc"
#include "Shapes2.inc"

#declare Model = union {
    object { Tetrahedron }

    scale <3.4, 3.4, 3.4>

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
