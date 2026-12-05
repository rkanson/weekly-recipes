#!/bin/sh
# Drop an empty org.opencontainers.image.licenses label. metadata-action emits
# that key with an empty value when the GitHub repo has no license. Annotation
# lines use a level prefix: manifest:org.opencontainers.image.licenses=
awk '
  /^[[:space:]]*$/ { next }
  /(^|:)org\.opencontainers\.image\.licenses=$/ { next }
  { print }
'
