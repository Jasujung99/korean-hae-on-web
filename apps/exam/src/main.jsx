import { render } from 'preact';
import { Exam } from './Exam.jsx';

const root = document.getElementById('app');
fetch('/exam.json')
  .then((res) => (res.ok ? res.json() : Promise.reject(new Error('exam ' + res.status))))
  .then((exam) => { root.textContent = ''; render(<Exam sets={exam.sets} intro={exam.intro} />, root); })
  .catch(() => { root.textContent = '시험지를 불러오지 못했어요. 새로 고침을 눌러 다시 열어 주세요.'; root.className = 'message'; });
