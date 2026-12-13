
#declare Model = union {
    box { <-6, -6, -6> <6, 6, 6> }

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
