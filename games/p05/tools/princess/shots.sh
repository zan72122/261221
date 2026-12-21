#!/bin/bash
# usage: tools/princess/shots.sh <name> "<view1> <view2> ..." [light] [extra-js]
# writes a montage to scratchpad/princess/<name>.jpg
SP=/tmp/claude-0/s/577544870784/scratchpad/princess
cd "$(dirname "$0")/../.."
name=$1; views=${2:-"front q side"}; light=${3:-studio}; extra=${4:-}
multi=""
for v in $views; do multi="$multi|$v:${extra}__dev.setView('$v');__dev.step(1/30,${STEPS:-40})"; done
multi=${multi:1}
node tools/shot.mjs "tools/princess/dev.html?light=$light" $SP/${name} --w=${W:-900} --h=${H:-900} --multi="$multi" || exit 1
files=""; for v in $views; do files="$files $SP/${name}_$v.png"; done
convert $files +append -quality 90 $SP/${name}.jpg && rm -f $files
echo "$SP/${name}.jpg"
