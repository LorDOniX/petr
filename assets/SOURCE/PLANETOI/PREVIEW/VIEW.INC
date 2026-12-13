
#include "colors.inc"

#declare Shadow = 0
#include "..\Model.inc"

object { Model
    rotate -15*x
}

camera {
   location  <0.0, 0, -100.0>
   up        <0.0, 0.22,   0.0>
   right     <0.22*640/480, 0,   0.0>
   look_at   <0.0, 0.0, 0>
}

plane {
    <0, 0, -1>, -10
    pigment {
        image_map { gif "..\..\Stars.gif" interpolate 4 }
        translate <-0.5, -0.5, 0>
        scale <40, 40, 1>
    }
    finish {
        phong 0
        phong_size 0
        ambient 0.6
        diffuse 0
    }
}

light_source { <50, 100, -60> colour rgb<0.6, 0.6, 0.6> }
light_source { <-200, 50, -100> colour rgb<0.6, 0.6, 0.6> }
light_source { <0, -20, -100> colour rgb<0.2, 0.2, 0.2> }
light_source { <0, 50, -100> colour rgb<0.2, 0.2, 0.2> }
light_source { <-30, 20, -100> colour rgb<0.2, 0.2, 0.2> }
light_source { <20, 20, -100> colour rgb<0.2, 0.2, 0.2> }
light_source { <-30, -30, 0> colour rgb<0.2, 0.2, 0.2> }
light_source { <20, -40, 0> colour rgb<0.2, 0.2, 0.2> }
