# Static site on nginx, listening on $PORT (8080 on Cloud Run).
FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/templates/default.conf.template
COPY index.html styles.css favicon.svg og-image.jpg /usr/share/nginx/html/
COPY src /usr/share/nginx/html/src
COPY assets /usr/share/nginx/html/assets
ENV PORT=8080
EXPOSE 8080
