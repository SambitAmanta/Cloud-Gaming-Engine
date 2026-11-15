# ☸️ Kubernetes & Agones Multi-Node Architecture

While NebulaStream uses the lightweight **Docker Engine API** for single-host edge compute (achieving instant container launches without cluster daemon overhead), scaling to a **distributed multi-region cloud fleet** requires Kubernetes.

This directory contains the production-grade Kubernetes architecture and **Agones** GameServer Custom Resource Definitions (CRDs).

---

## 🏗️ Architecture: Edge Nodes vs. Multi-Cluster Fleet

```
                        [ Global Anycast DNS / Ingress ]
                                      │
              ┌───────────────────────┴───────────────────────┐
              ▼                                               ▼
   Region US-East (K8s Cluster)                    Region EU-West (K8s Cluster)
   ├── Agones Fleet Controller                    ├── Agones Fleet Controller
   ├── Signaling Gateway Pods                     ├── Signaling Gateway Pods
   └── GPU Node Pool (NVIDIA Operator)            └── GPU Node Pool (NVIDIA Operator)
       ├── GameServer Pod 1 (NVIDIA GPU: 1)           ├── GameServer Pod 1 (NVIDIA GPU: 1)
       └── GameServer Pod 2 (NVIDIA GPU: 1)           └── GameServer Pod 2 (NVIDIA GPU: 1)
```

---

## 📄 Manifests Breakdown

| Manifest | Purpose | Engineering Details |
| :--- | :--- | :--- |
| [`game-runner-pod.yaml`](./game-runner-pod.yaml) | Direct K8s GPU Pod | Uses `hostNetwork: true` for zero-overhead UDP transit, mounts `/dev/uinput`, and requests `nvidia.com/gpu: 1`. |
| [`agones-gameserver.yaml`](./agones-gameserver.yaml) | Agones Custom Resource | Implements Google Cloud / Ubisoft's open-source standard for game servers with dynamic UDP port allocation and health checks. |
| [`gateway-deployment.yaml`](./gateway-deployment.yaml) | Control Plane | Deploys the Redis state store and the TypeScript Signaling & Orchestrator Gateway with LoadBalancer ingress. |

---

## 🚀 Deployment Instructions

### 1. Prerequisites
* Kubernetes Cluster (v1.26+) with GPU worker nodes.
* [NVIDIA GPU Operator](https://docs.nvidia.com/datacenter/cloud-native/gpu-operator/overview.html) installed.
* [Agones](https://agones.dev/site/docs/installation/) installed (`agones-system` namespace).

### 2. Deploying Control Plane
```bash
kubectl apply -f k8s/gateway-deployment.yaml
```

### 3. Deploying a Game Instance
```bash
# Direct K8s Pod
kubectl apply -f k8s/game-runner-pod.yaml

# Or via Agones GameServer CRD
kubectl apply -f k8s/agones-gameserver.yaml
```
