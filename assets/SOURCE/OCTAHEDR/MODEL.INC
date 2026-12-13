
#include "Shapes.inc"
#include "Shapes2.inc"

#declare Model = union {
    object { Octahedron }

    scale <6, 6, 6>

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
