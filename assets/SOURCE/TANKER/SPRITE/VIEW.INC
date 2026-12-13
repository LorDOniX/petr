
#include "colors.inc"

#include "..\Model.inc"

object { Model
    rotate 360*clock*z
    rotate 45*x
    translate <-0.4, 1, 0>
}

// ------ Shadow
union {
    box { <-6.5, -3.2, 3.2> <6.5, 3.2, 3.3> }
    box { <-8, -1.7, 3.2> <8, 1.7, 3.3> }
    cylinder { <-6.5, -1.7, 3.2> <-6.5, -1.7, 3.3> 1.5 }
    cylinder { < 6.5, -1.7, 3.2> < 6.5, -1.7, 3.3> 1.5 }
    cylinder { <-6.5,  1.7, 3.2> <-6.5,  1.7, 3.3> 1.5 }
    cylinder { < 6.5,  1.7, 3.2> < 6.5,  1.7, 3.3> 1.5 }

    texture { pigment { color rgb <97/255, 30/255, 111/255> } }
    finish {
        phong 0
        ambient 1
        diffuse 0
    }

    rotate 360*clock*z
    rotate 45*x
    translate <0.5, 0.5, 0>
}

camera {
   location  <0.0, 0, -100.0>
   up        <0.0, 0.175,   0.0>
   right     <0.175, 0,   0.0>
   look_at   <0.0, 0.0, 0>
}

background { color rgb <149/255, 34/255, 140/255> }

light_source { <50, 100, -60> colour rgb<0.6, 0.6, 0.6> }
light_source { <-200, 50, -100> colour rgb<0.6, 0.6, 0.6> }
light_source { <0, -20, -100> colour rgb<0.2, 0.2, 0.2> }
light_source { <0, 50, -100> colour rgb<0.2, 0.2, 0.2> }
light_source { <-30, 20, -100> colour rgb<0.2, 0.2, 0.2> }
light_source { <20, 20, -100> colour rgb<0.2, 0.2, 0.2> }
light_source { <-30, -30, 0> colour rgb<0.2, 0.2, 0.2> }
light_source { <20, -40, 0> colour rgb<0.2, 0.2, 0.2> }
