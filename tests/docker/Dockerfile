# The network suite's browser container: Node, a current browser, and the
# iptables and iproute2 the proxy uses to cut the network. Cypress starts its
# own Xvfb.
FROM cimg/node:24.15.0@sha256:0a67b6fa151ceac233d469a5915ca75a4a1c9e3854502ed7cc236f18c3a4f5c3

ARG BROWSER=chrome
ARG BVER=stable

USER root

COPY --from=scripts install-browser.sh /tmp/install-browser.sh

RUN /tmp/install-browser.sh "$BROWSER" "$BVER" \
  && apt-get install -y --no-install-recommends iptables iproute2 \
  && rm -rf /var/lib/apt/lists/* /tmp/install-browser.sh \
  && if [ "$BROWSER" = chrome ]; then "google-chrome-$BVER" --version; else /opt/firefox/firefox --version; fi
