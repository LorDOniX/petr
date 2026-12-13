
#include "textures.inc"

#declare MaxAngle = 25

#declare Pi180 = pi/180
#declare SinPhaseLeft = sin(PhaseLeft*Pi180)
#declare SinPhaseRight = sin(PhaseRight*Pi180)
#declare CosPhaseLeft = cos(PhaseLeft*Pi180)
#declare CosPhaseRight = cos(PhaseRight*Pi180)

#declare TrousersColor = pigment { MainColor }

// ----------- Surfaces
#declare DarkSurface = finish {
    phong 0.3
    phong_size 2
    ambient 0.2
    diffuse 0.8
}

#declare LightSurface = finish {
    phong 0.4
    phong_size 2
    ambient 1
    diffuse 0
}

// ----------- Foots
#declare LeftFoot = intersection {
    union {
        intersection {
            sphere { <0, -0.25, 0> 0.5 scale <2,1,1> }
            plane { <1, 0, 0> 0.1 }
        }

        intersection {
            intersection {
                sphere { <0, -0.25, 0> 0.5 scale <1.8,1,1> }
                plane { <0, -1, 0> 0.35 }
#if (SinPhaseLeft > 0)
                rotate MaxAngle*SinPhaseLeft*z
#end
            }
            plane { <-1, 0, 0> 0 }
        }

        intersection {
            sphere { <-0.2, -0.15, 0> 0.5 scale <1.5,1,1> }
            plane { <1, 0, 0> 0.2 }
        }
    }
    plane { <0, -1, 0> 0.35 }
    translate 0.5*x
    texture { pigment { color Black } }
    finish { DarkSurface }
}

#declare RightFoot = intersection {
    union {
        intersection {
            sphere { <0, -0.25, 0> 0.5 scale <2,1,1> }
            plane { <1, 0, 0> 0.1 }
        }

        intersection {
            intersection {
                sphere { <0, -0.25, 0> 0.5 scale <1.8,1,1> }
                plane { <0, -1, 0> 0.35 }
#if (SinPhaseRight > 0)
                rotate MaxAngle*SinPhaseRight*z
#end
            }
            plane { <-1, 0, 0> 0 }
        }

        intersection {
            sphere { <-0.2, -0.15, 0> 0.5 scale <1.5,1,1> }
            plane { <1, 0, 0> 0.2 }
        }
    }
    plane { <0, -1, 0> 0.35 }
    translate 0.5*x
    texture { pigment { color Black } }
    finish { DarkSurface }
}

// ----------- Legs
#declare LeftLeg = union {
    union {
        sphere { <0, 0, 0> 0.5
            texture { pigment { TrousersColor } }
            finish { DarkSurface }
        }

        cylinder { <0, 0, 0> <0, -1.4, 0> 0.5
            texture { pigment { TrousersColor } }
            finish { DarkSurface }
        }

        object { LeftFoot
            rotate MaxAngle*(1 - CosPhaseLeft)*z
            translate <0, -1.4, 0>
        }

        rotate -MaxAngle*(1 - CosPhaseLeft)*z
    }

    cone { <0, 0, 0> 0.5 <0, 1.4, 0> 0.68
        texture { pigment { TrousersColor } }
        finish { DarkSurface }
    }

    translate -1.4*y
}

#declare RightLeg = union {
    union {
        sphere { <0, 0, 0> 0.5
            texture { pigment { TrousersColor } }
            finish { DarkSurface }
        }

        cylinder { <0, 0, 0> <0, -1.4, 0> 0.5
            texture { pigment { TrousersColor } }
            finish { DarkSurface }
        }

        object { RightFoot
            rotate MaxAngle*(1 - CosPhaseRight)*z
            translate <0, -1.4, 0>
        }

        rotate -MaxAngle*(1 - CosPhaseRight)*z
    }

    cone { <0, 0, 0> 0.5 <0, 1.4, 0> 0.68
        texture { pigment { TrousersColor } }
        finish { DarkSurface }
    }

    translate -1.4*y
}

// ---------- Arms
#declare RightArm = union {
    sphere { <0, 0, 0> 0.5
        texture { pigment { MainColor } }
        finish { DarkSurface }
    }

    cone { <0, 0, 0> 0.5 <-0.5, -1.1, -0.4> 0.4
        texture { pigment { MainColor } }
        finish { DarkSurface }
    }

    sphere { <-0.5, -1.1, -0.4> 0.4
        texture { pigment { MainColor } }
        finish { DarkSurface }
    }

    cone { <-0.5, -1.1, -0.4> 0.4 <1, -1.3, -0.4> 0.3
        texture { pigment { MainColor } }
        finish { DarkSurface }
    }

    sphere { <0, 0, 0> 0.3
        scale <1.3, 1, 0.8>
        translate <1.2, -1.3, -0.4>

        texture { pigment { rgb <0.8, 0.6, 0.4> } }
        finish { DarkSurface }
    }
}

#declare LeftArm = union {
    sphere { <0, 0, 0> 0.5
        texture { pigment { MainColor } }
        finish { DarkSurface }
    }

    cone { <0, 0, 0> 0.5 <-0.7, -1.1, 0.1> 0.4
        texture { pigment { MainColor } }
        finish { DarkSurface }
    }

    sphere { <-0.7, -1.1, 0.1> 0.4
        texture { pigment { MainColor } }
        finish { DarkSurface }
    }

    cone { <-0.7, -1.1, 0.1> 0.4 <-1.4, -1.2, 1.6> 0.3
        texture { pigment { MainColor } }
        finish { DarkSurface }
    }

    sphere { <0, 0, 0> 0.3
        scale <1, 1.3, 0.8>
        translate <-1.6, -1.2, 1.7>

        texture { pigment { rgb <0.8, 0.6, 0.4> } }
        finish { DarkSurface }
    }
}

// *********** Model declaration
#declare Model = union {

// -------- trousers
    object { LeftLeg
        translate 0.5*z
        rotate -MaxAngle*SinPhaseLeft*z
    }

    object { RightLeg
        translate -0.5*z
        rotate -MaxAngle*SinPhaseRight*z
    }

    sphere { <0, 0, 0> 0.82
        texture { pigment { TrousersColor } }
        finish { DarkSurface }
        scale <1,1,1.5>
    }

// ------- body
    union {
        cylinder { <0, 0, 0> <0, 2, 0> 0.8 scale <1,1,1.5> }
        sphere { <0, 2, 0> 0.8 scale <1,1,1.5> }

        texture { pigment { MainColor } }
        finish { DarkSurface }
    }

    object { RightArm
        rotate 80*z
        rotate 25*y
        translate <0, 2.1, -0.9>
    }

    object { LeftArm
        rotate 180*y
        rotate 30*z
        translate <0, 2.1, 0.9>
    }

// ------- head
    union {
        cylinder { <0, 2, 0> <0, 3.6, 0> 0.4 }
        sphere { <0, 3.6, 0> 0.8 }
        sphere { <0.79, 3.5, 0> 0.12 }
        cylinder { <0, 3.57, -0.82> <0, 3.57, 0.82> 0.14 }

        texture { pigment { rgb <0.8, 0.6, 0.4> } }
        finish { DarkSurface }
    }

// ------ face
    intersection {
        union {
            cylinder { <0.2, 3.7, -0.27> <0.9, 3.7, -0.27> 0.1 }
            cylinder { <0.2, 3.7,  0.27> <0.9, 3.7,  0.27> 0.1 }
        }

        sphere { <0, 3.6, 0> 0.81 }

        texture { pigment { color Blue } }
        finish { DarkSurface }
    }

    intersection {
        box { <0.2, 3.15, -0.22> <0.78, 3.25, 0.22> }
        sphere { <0, 3.6, 0> 0.81 }

        texture { pigment { color Red } }
        finish { DarkSurface }
    }

// ------ hear
    difference {
        union {
            sphere { <0, 3.6, 0> 0.9 }
            cylinder { <0, 3.6, 0> <0, 3, 0> 0.9 }
        }
        box { <0.5, 3.9, -4> <4, 0, 5> }
        plane { <0, 1, 0> 3.1 }
        cylinder { <0, 3.5, -4> <0, 3.5, 4> 0.3 }
        box { <0, 3.5, -4> <4, 0, 4> }
        box { <-0.3, 3.5, -4> <4, 0, 4> }

        texture { pigment { color rgb <0.2, 0.1, 0> } }
        finish { DarkSurface }
    }

    intersection {
        sphere { <0, 3.6, 0> 1.1 }
        plane { <0.8, -1, 0>, -2.5 }

        texture { pigment { color Black } }
        finish { DarkSurface }
    }

    intersection {
        sphere { <0, 3.6, 0> 1.11 }
        plane { <0.8, -1, 0>, -2.51 }
        plane { <0, 0, 1> 0.25 }
        plane { <0, 0, -1> 0.25 }

        texture { pigment { color White } }
        finish { DarkSurface }
    }

// ------- rocket
    union {
        difference {
            cylinder { <-1.8, 3.1, -1.3> <2.6, 3.1, -1.3> 0.5 }
            cylinder { <-3, 3.1, -1.3> <4, 3.1, -1.3> 0.4 }
        }

        difference {
            cone { <2.59, 3.1, -1.3> 0.5 <2.8, 3.1, -1.3> 0.65 }
            cone { <2.58, 3.1, -1.3> 0.4 <2.81, 3.1, -1.3> 0.62 }
        }

        box { <-0.2, -0.06, -0.3> <0.45, 0.06, 0.3>
            rotate 80*z
            translate <1.6, 2.1, -1.3>
        }

        box { <-0.6, -0.12, -0.15> <0.45, 0.12, 0.15>
            rotate 80*z
            translate <1.8, 2.1, -1.3>
        }

        box { <-0.2, -0.06, -0.3> <0.45, 0.06, 0.3>
            rotate 80*z
            translate <2.0, 2.1, -1.3>
        }

        cylinder { <1.5, 1.8, -1.3> <2.6, 2.5, -1.3> 0.2 }

        cylinder { <1.0, 2.6, -1.3> <1.6, 1.8, -1.3> 0.15 }

        box { <-2.0, 2.1, -1.4> <-0.8, 2.4, -1.2> rotate -10*z }

        texture { Chrome_Texture }
    }

    difference {
        cylinder { <2.2, 3.1, -1.3> <2.5, 3.1, -1.3> 0.51 }
        cylinder { <-3, 3.1, -1.3> <4, 3.1, -1.3> 0.45 }
    
        texture { pigment { color White } }
        finish { DarkSurface }
    }

    difference {
        cylinder { <-1.5, 3.1, -1.3> <-1.8, 3.1, -1.3> 0.51 }
        cylinder { <-3, 3.1, -1.3> <4, 3.1, -1.3> 0.45 }
    
        texture { pigment { color Red } }
        finish { DarkSurface }
    }

    difference {
        cylinder { <-1.5, 3.1, -1.3> <-0.2, 3.1, -1.3> 0.51 }
        cylinder { <-3, 3.1, -1.3> <4, 3.1, -1.3> 0.45 }
    
        texture { pigment { color White } }
        finish { DarkSurface }
    }

    translate 0.3*(abs(CosPhaseLeft))*y
    translate -1.1*y
}
