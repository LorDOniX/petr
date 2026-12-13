
#include "colors.inc"

#declare Shadow = 0
#include "..\Model.inc"

object { Model
    rotate -360*clock*y
    rotate -45*x
}

camera {
   location  <0.0, 0, -100.0>
   up        <0.0, 0.2,   0.0>
   right     <0.2, 0,   0.0>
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
