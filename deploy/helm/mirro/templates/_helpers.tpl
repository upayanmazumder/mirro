{{- define "mirro.name" -}}
mirro
{{- end -}}

{{- define "mirro.labels" -}}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" }}
app.kubernetes.io/name: {{ include "mirro.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/part-of: mirro
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end -}}

{{- define "mirro.componentLabels" -}}
{{ include "mirro.labels" .root }}
app.kubernetes.io/component: {{ .component }}
{{- end -}}

{{- define "mirro.selectorLabels" -}}
app.kubernetes.io/name: {{ include "mirro.name" .root }}
app.kubernetes.io/instance: {{ .root.Release.Name }}
app.kubernetes.io/component: {{ .component }}
{{- end -}}

{{- define "mirro.image" -}}
{{- printf "%s:%s" .repository .tag -}}
{{- end -}}

{{- define "mirro.postgresImage" -}}
postgres:18.7-alpine@sha256:8b91ad9fee480dd9c050dd82285299bd6922db2a7cf19afb00fdb936ec561ce5
{{- end -}}

{{- define "mirro.imagePullSecrets" -}}
{{- with .Values.imagePullSecrets }}
imagePullSecrets:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- end -}}

{{- define "mirro.podSecurityContext" -}}
runAsNonRoot: true
seccompProfile:
  type: RuntimeDefault
{{- end -}}

{{- define "mirro.containerSecurityContext" -}}
allowPrivilegeEscalation: false
readOnlyRootFilesystem: true
capabilities:
  drop: [ALL]
{{- end -}}

{{- define "mirro.envFrom" -}}
- configMapRef:
    name: mirro-config
{{- end -}}

{{/*
Secret variables for one service from files/secret-keys.yaml, generated from catalog/config.yaml.
A compromised workload then holds only the keys its service needs.
Keys are optional, as with the former secretRef, so unset optional secrets do not block startup.
*/}}
{{- define "mirro.secretEnv" -}}
{{- $keys := index (.root.Files.Get "files/secret-keys.yaml" | fromYaml) .service -}}
{{- range $keys }}
- name: {{ . }}
  valueFrom:
    secretKeyRef:
      name: {{ $.root.Values.secrets.existingSecret }}
      key: {{ . }}
      optional: true
{{- end }}
{{- end -}}

{{- define "mirro.instanceEnv" -}}
- name: MIRRO_INSTANCE_ID
  valueFrom:
    fieldRef:
      fieldPath: metadata.name
{{- end -}}

{{- define "mirro.affinity" -}}
affinity:
  podAntiAffinity:
    preferredDuringSchedulingIgnoredDuringExecution:
      - weight: 100
        podAffinityTerm:
          labelSelector:
            matchLabels:
              {{- include "mirro.selectorLabels" (dict "root" .root "component" .component) | nindent 14 }}
          topologyKey: kubernetes.io/hostname
  {{- if .root.Values.nodeAffinityHost }}
  nodeAffinity:
    requiredDuringSchedulingIgnoredDuringExecution:
      nodeSelectorTerms:
        - matchExpressions:
            - key: kubernetes.io/hostname
              operator: In
              values:
                - {{ .root.Values.nodeAffinityHost }}
  {{- end }}
{{- end -}}

{{- define "mirro.config" -}}
{{- $defaults := .Files.Get "files/config-defaults.yaml" | fromYaml -}}
{{- $overrides := .Values.config | default (dict) -}}
{{- toYaml (mergeOverwrite (dict) $defaults $overrides) -}}
{{- end -}}
