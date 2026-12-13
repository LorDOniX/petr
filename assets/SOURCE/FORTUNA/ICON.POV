
#include "colors.inc"
#include "textures.inc"
#include "glass.inc"

sphere { <0, 0, 0>, 20.0
 texture {
    finish {
        ambient 0.1
        diffuse 0.3
        phong 0.3
        phong_size 5
        roughness 0.001
        specular 2
        refraction 1
        reflection 0.6
        ior 1.9
    }
    pigment { color rgbf <0.6, 0.85, 1, 0.96> }
 }
}

camera {
  location  <0, 0, -50>
  up        <0.0, 1,   0.0>
  right     <1, 0, 0>
  look_at   <0, 0, 0>
}

background { color rgb <0.3, 0.3, 0.3> }

light_source { <-50,  50, -100> color White }
light_source { < -40,  40, -100> color White }
