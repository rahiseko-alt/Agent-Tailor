# 労務管理CRM の土台: ERPNext v16 + Frappe HR v16 + 日本向けの追加アプリ（roumu_jp）
# 版はすべて固定する。上げるときは3つの版をそろえて変え、integration-test.sh で確かめる
ARG BASE_IMAGE=frappe/erpnext:v16.62.0
FROM ${BASE_IMAGE}
ARG HRMS_VERSION=v16.60.2
WORKDIR /home/frappe/frappe-bench
RUN bench get-app --branch ${HRMS_VERSION} --skip-assets hrms https://github.com/frappe/hrms
COPY --chown=frappe:frappe apps/roumu_jp /home/frappe/frappe-bench/apps/roumu_jp
RUN rm -rf apps/roumu_jp/dev \
 && (./env/bin/uv pip install --python ./env/bin/python -e apps/roumu_jp 2>/dev/null || ./env/bin/pip install --no-cache-dir -e apps/roumu_jp) \
 && ls -1 apps > sites/apps.txt \
 && rm -rf sites/assets && ln -s /home/frappe/frappe-bench/assets sites/assets \
 && bench build --apps hrms,roumu_jp \
 && bench compile-po-to-mo --app roumu_jp --force \
 && rm sites/assets  # 起動のたびに entrypoint.sh が作り直す。残すと volume の初回の写しとぶつかる
# 画面の自動更新（socket.io）が「Invalid origin」で断られないよう、Origin を開いた場所の名前にそろえる
USER root
RUN sed -i 's|proxy_set_header Origin $proxy_x_forwarded_proto://${FRAPPE_SITE_NAME_HEADER};|proxy_set_header Origin $proxy_x_forwarded_proto://$host;|' /templates/nginx/frappe.conf.template \
 && grep -q 'Origin $proxy_x_forwarded_proto://$host;' /templates/nginx/frappe.conf.template
USER frappe
