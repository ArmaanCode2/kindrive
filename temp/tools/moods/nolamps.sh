O="NOLIGHTS=2|PICS=0|SIZE=1920x1080|PLACES=3600,5700,6400,7100|SETTLE=1500|TIMES=20.3,23|WEATHERS=clear,rain,storm|VIEWS=chase"
node ../turn.mjs node ../batch.mjs "ohigh|$O" "olow|TIER=low|$O" "nopic|NOLIGHTS=2|SIZE=1280x720|PLACES=6400|TIMES=23|WEATHERS=rain|VIEWS=chase" > ../f5.log 2>&1
