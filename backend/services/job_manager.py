import logging
import uuid
import time
import queue
import threading
from datetime import datetime
from typing import Dict, Any, List, Optional

logger = logging.getLogger("ADA.JobManager")

class DiscoveryJob:
    def __init__(self, job_id: str, repo_url: str, format_type: str = "docx"):
        self.job_id = job_id
        self.repo_url = repo_url
        self.format_type = format_type
        self.status = "running"  # "running", "completed", "error"
        self.current_step = "repo"
        self.completed_steps: List[str] = []
        self.logs: List[str] = []
        self.payload: Optional[Dict[str, Any]] = None
        self.report_path: Optional[str] = None
        self.error: Optional[str] = None
        self.created_at = datetime.now().isoformat()
        self.updated_at = datetime.now().isoformat()

        # Lock for thread-safe state mutation
        self._lock = threading.Lock()
        # Event queues for active SSE streaming subscribers
        self._subscribers: List[queue.Queue] = []
        # History of raw SSE event strings emitted so far (for catching up new/reconnected streams)
        self.event_history: List[str] = []

    def subscribe(self) -> queue.Queue:
        """Register a new SSE stream subscriber queue. Replay event history for sync."""
        q: queue.Queue = queue.Queue()
        with self._lock:
            # Replay previous events so reconnected clients get full context
            for event_str in self.event_history:
                q.put(event_str)
            self._subscribers.append(q)
        return q

    def unsubscribe(self, q: queue.Queue) -> None:
        """Unregister an SSE stream subscriber queue."""
        with self._lock:
            if q in self._subscribers:
                self._subscribers.remove(q)

    def publish_event(self, event_str: str) -> None:
        """Broadcast an SSE event string to all active subscribers and append to history."""
        with self._lock:
            self.event_history.append(event_str)
            self.updated_at = datetime.now().isoformat()
            dead_queues = []
            for q in self._subscribers:
                try:
                    q.put_nowait(event_str)
                except queue.Full:
                    dead_queues.append(q)
            for dq in dead_queues:
                if dq in self._subscribers:
                    self._subscribers.remove(dq)

    def update_agent_start(self, agent_id: str) -> None:
        with self._lock:
            self.current_step = agent_id
            self.updated_at = datetime.now().isoformat()

    def update_agent_complete(self, agent_id: str, new_logs: List[str]) -> None:
        with self._lock:
            if agent_id not in self.completed_steps:
                self.completed_steps.append(agent_id)
            for log in new_logs:
                if log not in self.logs:
                    self.logs.append(log)
            self.updated_at = datetime.now().isoformat()

    def mark_completed(self, payload: Dict[str, Any], report_path: str) -> None:
        with self._lock:
            self.status = "completed"
            self.payload = payload
            self.report_path = report_path
            self.updated_at = datetime.now().isoformat()

    def mark_error(self, error_msg: str) -> None:
        with self._lock:
            self.status = "error"
            self.error = error_msg
            self.updated_at = datetime.now().isoformat()

    def to_dict(self) -> Dict[str, Any]:
        with self._lock:
            return {
                "job_id": self.job_id,
                "repo_url": self.repo_url,
                "format_type": self.format_type,
                "status": self.status,
                "current_step": self.current_step,
                "completed_steps": list(self.completed_steps),
                "logs": list(self.logs),
                "payload": self.payload,
                "report_path": self.report_path,
                "error": self.error,
                "created_at": self.created_at,
                "updated_at": self.updated_at
            }


class JobManager:
    _instance = None
    _lock = threading.Lock()

    def __new__(cls):
        with cls._lock:
            if cls._instance is None:
                cls._instance = super(JobManager, cls).__new__(cls)
                cls._instance._jobs = {}
                cls._instance._start_cleanup_thread()
            return cls._instance

    def _start_cleanup_thread(self):
        """Starts a background thread to clear out jobs older than 1 hour to prevent memory leaks."""
        def cleanup_loop():
            while True:
                time.sleep(3600)  # Run every hour
                self._cleanup_old_jobs()
        
        t = threading.Thread(target=cleanup_loop, daemon=True)
        t.start()
        
    def _cleanup_old_jobs(self):
        with self._lock:
            current_time = datetime.now()
            to_delete = []
            for job_id, job in self._jobs.items():
                updated = datetime.fromisoformat(job.updated_at)
                if (current_time - updated).total_seconds() > 3600:
                    to_delete.append(job_id)
            for jid in to_delete:
                del self._jobs[jid]
            if to_delete:
                logger.info(f"Garbage collected {len(to_delete)} old jobs to prevent memory leak.")

    def create_job(self, repo_url: str, format_type: str = "docx") -> DiscoveryJob:
        job_id = str(uuid.uuid4())
        job = DiscoveryJob(job_id=job_id, repo_url=repo_url, format_type=format_type)
        with self._lock:
            self._jobs[job_id] = job
        logger.info(f"Created new discovery job: {job_id} for {repo_url}")
        return job

    def get_job(self, job_id: str) -> Optional[DiscoveryJob]:
        with self._lock:
            return self._jobs.get(job_id)

    def list_jobs(self) -> List[Dict[str, Any]]:
        with self._lock:
            return [job.to_dict() for job in self._jobs.values()]

job_manager = JobManager()
