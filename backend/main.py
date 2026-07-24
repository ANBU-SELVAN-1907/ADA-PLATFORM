import logging
import os
import time
import queue
import threading
from datetime import datetime
from pathlib import Path
from typing import Optional, Literal
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, StreamingResponse
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
from pydantic import BaseModel
import json

from config import settings
from agents.orchestration import construct_discovery_graph
from services.report_service import ReportService
from services.job_manager import job_manager, DiscoveryJob
from services.llm_service import (
    active_provider_var, 
    omniroute_url_var, 
    omniroute_model_var,
    omniroute_key_var,
    openai_key_var,
    gemini_key_var
)


logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s"
)
logger = logging.getLogger("ADA.Main")


def _safe_json(obj: object) -> str:
    """JSON-serialize an object, converting any non-serializable types to strings."""
    def default(o):
        if isinstance(o, set):
            return list(o)
        return str(o)
    return json.dumps(obj, default=default)


app = FastAPI(
    title="Deloitte AI Insights â€” Deep Schematic Discovery Engine",
    version=settings.APP_VERSION,
    description="Multi-agent framework for non-cloning codebase topology mapping and security scanning."
)

def get_real_ip(request: Request) -> str:
    """Extract real client IP handling AWS ALB / CloudFront X-Forwarded-For headers."""
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return get_remote_address(request)

limiter = Limiter(key_func=get_real_ip)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:5173")
origins = [o.strip() for o in FRONTEND_URL.split(",") if o.strip()]
allow_credentials = False if "*" in origins else True

# CORS middleware for secure cross-origin resource sharing
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=allow_credentials,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["X-XSS-Protection"] = "1; mode=block"
    return response


class DiscoveryRequest(BaseModel):
    repo_url: str
    job_id: Optional[str] = None
    github_token: Optional[str] = None
    omniroute_key: Optional[str] = None
    omniroute_url: Optional[str] = None
    omniroute_model: Optional[str] = None
    openai_key: Optional[str] = None
    gemini_key: Optional[str] = None
    active_provider: Optional[str] = None
    format: Literal["docx", "pdf"] = "docx"


@app.post("/api/v1/discover")
@limiter.limit("5/minute")
async def run_discovery(request: Request, payload: DiscoveryRequest):
    logger.info(f"Discovery request received: {payload.repo_url} [{payload.format.upper()}]")

    omniroute_api_key = payload.omniroute_key or os.getenv("ADA_OMNIROUTE_KEY", "")
    openai_api_key = payload.openai_key or os.getenv("ADA_OPENAI_KEY", os.getenv("OPENAI_API_KEY", ""))
    gemini_api_key = payload.gemini_key or os.getenv("ADA_GEMINI_KEY", os.getenv("GEMINI_API_KEY", ""))

    is_bedrock_active = (payload.active_provider == "bedrock") or (settings.USE_BEDROCK)

    # Allow: Bedrock active (IAM role — no key needed), OR any user-provided API key
    if not is_bedrock_active and not (omniroute_api_key or openai_api_key or gemini_api_key):
        raise HTTPException(
            status_code=400,
            detail="No LLM provider configured. Add an API key in Settings, or deploy to AWS to use Bedrock automatically."
        )

    # Full initial state â€” all keys pre-declared so LangGraph carries them correctly
    initial_state = {
        "repo_url": payload.repo_url,
        "github_token": payload.github_token or os.getenv("ADA_GITHUB_TOKEN", None),
        "active_provider": payload.active_provider,
        "api_keys": {
            "omniroute": omniroute_api_key,
            "openai": openai_api_key,
            "gemini": gemini_api_key
        },

        # Populated by repo_agent
        "repo_owner": "",
        "repo_name": "",
        "repo_branch": "",
        "repo_structure": {},           # flat dict: path -> size string
        "high_value_contents": {},      # dict: path -> file content string
        "application_overview": {},     # AI-generated summary of the repo

        # Populated by analysis agents
        "technology_stack": {},
        "dependency_analysis": {},
        "infrastructure_insights": {},
        "security_observability": {},
        "doc_analysis": {},
        "telemetry_analysis": {},
        "schematic_analysis": {},

        # Populated by architecture_agent
        "architecture_graph": [],       # list of ASCII diagram lines
        "architecture_observations": [], # list of CAST-style observation strings

        "report_payload": {},
        "execution_logs": []
    }

    try:
        compiled_graph = construct_discovery_graph()
        logger.info("LangGraph pipeline compiled. Invoking 7-agent discovery chain...")
        token = active_provider_var.set(payload.active_provider)
        url_token = omniroute_url_var.set(payload.omniroute_url)
        model_token = omniroute_model_var.set(payload.omniroute_model)
        key_token = omniroute_key_var.set(payload.omniroute_key)
        openai_token = openai_key_var.set(payload.openai_key)
        gemini_token = gemini_key_var.set(payload.gemini_key)
        try:
            final_state = compiled_graph.invoke(initial_state)
        finally:
            active_provider_var.reset(token)
            omniroute_url_var.reset(url_token)
            omniroute_model_var.reset(model_token)
            omniroute_key_var.reset(key_token)
            openai_key_var.reset(openai_token)
            gemini_key_var.reset(gemini_token)

        # Propagate repo_url into final state for the report service
        final_state["repo_url"] = payload.repo_url

        repo_base = final_state.get("repo_name") or payload.repo_url.split("/")[-1].replace(".git", "")
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        base_name = f"{repo_base}_{timestamp}"

        reporter = ReportService()
        output_filepath = reporter.compile_report(
            payload=final_state,
            base_name=base_name,
            output_dir=settings.OUTPUT_DIR,
            file_format=payload.format
        )

        # Construct the response payload matching DiscoveryPayload schema
        response_payload = {
            "repo_url": final_state.get("repo_url", payload.repo_url),
            "repo_name": final_state.get("repo_name", ""),
            "repo_owner": final_state.get("repo_owner", ""),
            "files_scanned": len(final_state.get("repo_structure", {})),
            "application_overview": final_state.get("application_overview", {}),
            "technology_stack": final_state.get("technology_stack", {}),
            "dependency_analysis": final_state.get("dependency_analysis", {}),
            "infrastructure_insights": final_state.get("infrastructure_insights", {}),
            "security_observability": final_state.get("security_observability", {}),
            "telemetry_analysis": final_state.get("telemetry_analysis", {}),
            "schematic_analysis": final_state.get("schematic_analysis", {}),
            "doc_analysis": final_state.get("doc_analysis", {}),
            "architecture_graph": final_state.get("architecture_graph", []),
            "architecture_observations": final_state.get("architecture_observations", [])
        }

        # Convert local absolute path to public download path or use S3 URL
        if output_filepath.startswith("http://") or output_filepath.startswith("https://"):
            download_path = output_filepath
        else:
            download_path = f"/output/{Path(output_filepath).name}"

        logger.info(f"Report successfully compiled: {output_filepath}")
        return {
            "status": "success",
            "message": f"Enterprise discovery report compiled as {payload.format.upper()}.",
            "report_path": download_path,
            "repo": f"{final_state.get('repo_owner','')}/{final_state.get('repo_name','')}",
            "files_scanned": len(final_state.get("repo_structure", {})),
            "manifests_fetched": len(final_state.get("high_value_contents", {})),
            "payload": response_payload
        }

    except Exception as e:
        logger.exception("Fatal error during multi-agent pipeline execution.")
        raise HTTPException(status_code=500, detail=f"Pipeline Execution Fault: {str(e)}")


@app.get("/api/v1/discover/jobs/{job_id}/status")
async def get_job_status(job_id: str):
    """Retrieve full job status, logs, and payload for session hydration."""
    job = job_manager.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return job.to_dict()


@app.post("/api/v1/discover/stream")
@limiter.limit("5/minute")
async def run_discovery_stream(request: Request, payload: DiscoveryRequest):
    logger.info(f"Discovery stream request received: {payload.repo_url} [{payload.format.upper()}] (job_id: {payload.job_id})")

    omniroute_api_key = payload.omniroute_key or os.getenv("ADA_OMNIROUTE_KEY", "")
    openai_api_key = payload.openai_key or os.getenv("ADA_OPENAI_KEY", os.getenv("OPENAI_API_KEY", ""))
    gemini_api_key = payload.gemini_key or os.getenv("ADA_GEMINI_KEY", os.getenv("GEMINI_API_KEY", ""))

    is_bedrock_active = (payload.active_provider == "bedrock") or (settings.USE_BEDROCK)

    if not is_bedrock_active and not (omniroute_api_key or openai_api_key or gemini_api_key):
        raise HTTPException(
            status_code=400,
            detail="No LLM provider configured. Add an API key in Settings, or deploy to AWS to use Bedrock automatically."
        )

    # Get existing job or create a new one
    job_id = payload.job_id
    existing_job = job_manager.get_job(job_id) if job_id else None

    if existing_job:
        job = existing_job
        logger.info(f"Re-attaching subscriber to existing job {job.job_id} [Status: {job.status}]")
    else:
        job = job_manager.create_job(repo_url=payload.repo_url, format_type=payload.format)
        logger.info(f"Initiated new discovery job {job.job_id}")

    initial_state = {
        "repo_url": payload.repo_url,
        "github_token": payload.github_token or os.getenv("ADA_GITHUB_TOKEN", None),
        "active_provider": payload.active_provider,
        "api_keys": {
            "omniroute": omniroute_api_key,
            "openai": openai_api_key,
            "gemini": gemini_api_key
        },
        "repo_owner": "",
        "repo_name": "",
        "repo_branch": "",
        "repo_structure": {},
        "high_value_contents": {},
        "application_overview": {},
        "technology_stack": {},
        "dependency_analysis": {},
        "infrastructure_insights": {},
        "security_observability": {},
        "doc_analysis": {},
        "telemetry_analysis": {},
        "schematic_analysis": {},
        "architecture_graph": [],
        "architecture_observations": [],
        "report_payload": {},
        "execution_logs": []
    }

    _active_provider = payload.active_provider
    _omniroute_url = payload.omniroute_url
    _omniroute_model = payload.omniroute_model
    _omniroute_key = payload.omniroute_key
    _openai_key = payload.openai_key
    _gemini_key = payload.gemini_key

    # Start pipeline thread ONLY if this job has not started yet
    if not existing_job or (job.status == "running" and len(job.event_history) == 0):
        def run_pipeline():
            active_provider_var.set(_active_provider)
            omniroute_url_var.set(_omniroute_url)
            omniroute_model_var.set(_omniroute_model)
            omniroute_key_var.set(_omniroute_key)
            openai_key_var.set(_openai_key)
            gemini_key_var.set(_gemini_key)

            # Publish initial job_init & first agent_start events
            job.publish_event(f"event: job_init\ndata: {_safe_json({'jobId': job.job_id})}\n\n")
            job.update_agent_start("repo")
            job.publish_event(f"event: agent_start\ndata: {_safe_json({'agentId': 'repo', 'jobId': job.job_id})}\n\n")

            try:
                compiled_graph = construct_discovery_graph()
                current_state = initial_state.copy()

                NODE_TO_STEP_ID = {
                    "repository_analyzer": "repo",
                    "technology_discovery": "tech",
                    "dependency_discovery": "dep",
                    "infrastructure_discovery": "infra",
                    "security_auditor": "sec",
                    "documentation_miner": "doc",
                    "architecture_analyzer": "arch",
                    "telemetry_analyzer": "tele",
                    "schematic_analyzer": "schem",
                    "report_generator": "report"
                }
                steps_order = list(NODE_TO_STEP_ID.keys())

                def get_next_node(current_node: str) -> Optional[str]:
                    try:
                        idx = steps_order.index(current_node)
                        if idx + 1 < len(steps_order):
                            return steps_order[idx + 1]
                    except ValueError:
                        pass
                    return None

                PARALLEL_ANALYSIS_STEPS = ["tech", "dep", "infra", "sec", "doc", "arch", "tele", "schem"]

                for output in compiled_graph.stream(initial_state):
                    for node_name, state_delta in output.items():
                        current_state.update(state_delta)
                        step_id = NODE_TO_STEP_ID.get(node_name)
                        if step_id:
                            logs = state_delta.get("execution_logs", [])
                            if not logs:
                                logs = [f"Agent {step_id.upper()} execution completed successfully."]
                            
                            job.update_agent_complete(step_id, logs)
                            job.publish_event(f"event: agent_complete\ndata: {_safe_json({'agentId': step_id, 'logs': logs, 'jobId': job.job_id})}\n\n")
                            
                            if step_id == "repo":
                                for p_step in PARALLEL_ANALYSIS_STEPS:
                                    job.update_agent_start(p_step)
                                    job.publish_event(f"event: agent_start\ndata: {_safe_json({'agentId': p_step, 'jobId': job.job_id})}\n\n")
                            elif step_id in PARALLEL_ANALYSIS_STEPS:
                                # If all parallel steps completed, trigger report agent start
                                all_parallel_done = all(job.agent_status.get(s) == "completed" for s in PARALLEL_ANALYSIS_STEPS)
                                if all_parallel_done and job.agent_status.get("report") != "active":
                                    job.update_agent_start("report")
                                    job.publish_event(f"event: agent_start\ndata: {_safe_json({'agentId': 'report', 'jobId': job.job_id})}\n\n")

                # Compile report
                repo_base = current_state.get("repo_name") or payload.repo_url.split("/")[-1].replace(".git", "")
                timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
                base_name = f"{repo_base}_{timestamp}"

                reporter = ReportService()
                output_filepath = reporter.compile_report(
                    payload=current_state,
                    base_name=base_name,
                    output_dir=settings.OUTPUT_DIR,
                    file_format=payload.format
                )

                response_payload = {
                    "repo_url": current_state.get("repo_url", payload.repo_url),
                    "repo_name": current_state.get("repo_name", ""),
                    "repo_owner": current_state.get("repo_owner", ""),
                    "files_scanned": len(current_state.get("repo_structure", {})),
                    "application_overview": current_state.get("application_overview", {}),
                    "technology_stack": current_state.get("technology_stack", {}),
                    "dependency_analysis": current_state.get("dependency_analysis", {}),
                    "infrastructure_insights": current_state.get("infrastructure_insights", {}),
                    "security_observability": current_state.get("security_observability", {}),
                    "telemetry_analysis": current_state.get("telemetry_analysis", {}),
                    "schematic_analysis": current_state.get("schematic_analysis", {}),
                    "doc_analysis": current_state.get("doc_analysis", {}),
                    "architecture_graph": current_state.get("architecture_graph", []),
                    "architecture_observations": current_state.get("architecture_observations", [])
                }

                download_path = output_filepath if (output_filepath.startswith("http://") or output_filepath.startswith("https://")) else f"/output/{Path(output_filepath).name}"

                complete_data = {
                    "status": "success",
                    "message": f"Enterprise discovery report compiled as {payload.format.upper()}.",
                    "report_path": download_path,
                    "repo": f"{current_state.get('repo_owner','')}/{current_state.get('repo_name','')}",
                    "files_scanned": len(current_state.get("repo_structure", {})),
                    "manifests_fetched": len(current_state.get("high_value_contents", {})),
                    "payload": response_payload,
                    "jobId": job.job_id
                }
                job.mark_completed(response_payload, download_path)
                job.publish_event(f"event: complete\ndata: {_safe_json(complete_data)}\n\n")

            except Exception as e:
                logger.exception(f"Error during streaming discovery pipeline for job {job.job_id}")
                job.mark_error(str(e))
                job.publish_event(f"event: error\ndata: {_safe_json({'detail': str(e), 'jobId': job.job_id})}\n\n")

        pipeline_thread = threading.Thread(target=run_pipeline, daemon=True)
        pipeline_thread.start()

    def sse_generator():
        sub_queue = job.subscribe()
        HEARTBEAT_INTERVAL = 15  # seconds
        last_heartbeat = time.monotonic()
        try:
            while True:
                now = time.monotonic()
                timeout = max(0.1, HEARTBEAT_INTERVAL - (now - last_heartbeat))
                try:
                    event_item = sub_queue.get(timeout=timeout)
                    yield event_item
                    if "event: complete" in event_item or "event: error" in event_item:
                        break
                except queue.Empty:
                    yield ": heartbeat\n\n"
                    last_heartbeat = time.monotonic()
        finally:
            job.unsubscribe(sub_queue)

    return StreamingResponse(sse_generator(), media_type="text/event-stream", headers={"X-Job-ID": job.job_id})


@app.get("/api/v1/health")
async def health_check(request: Request):
    return {
        "status": "healthy",
        "engine": settings.APP_TYPE,
        "version": settings.APP_VERSION,
        "framework_layer": settings.VERSION_COUNT,
        # Tells the frontend whether Bedrock is active (AWS deployment with IAM role)
        # Frontend uses this to auto-select Bedrock as the default provider
        "bedrock_mode": settings.USE_BEDROCK,
    }

# 1. Mount the output directory to enable safe downloads
output_dir = Path("output")
output_dir.mkdir(parents=True, exist_ok=True)
app.mount("/output", StaticFiles(directory=output_dir), name="output")

# 2. Mount the production-built React assets if available
frontend_dist_path = Path(__file__).parent / "frontend" / "dist"
if frontend_dist_path.exists():
    app.mount("/assets", StaticFiles(directory=frontend_dist_path / "assets"), name="assets")

    @app.get("/{catchall:path}")
    async def serve_spa(catchall: str):
        file_path = (frontend_dist_path / catchall).resolve()
        dist_path = frontend_dist_path.resolve()
        try:
            if file_path.is_relative_to(dist_path) and file_path.exists() and file_path.is_file():
                return FileResponse(file_path)
        except Exception:
            pass
        return FileResponse(dist_path / "index.html")


