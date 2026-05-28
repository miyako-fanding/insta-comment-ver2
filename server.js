// 1. 필요한 라이브러리들을 불러옵니다.
require('dotenv').config(); // .env 파일의 환경 변수를 불러오는 모듈
const express = require('express');
const path = require('path');
const { ApifyClient } = require('apify-client'); // Apify 클라이언트 추가

// 2. Express 애플리케이션 및 Apify 클라이언트 초기화
const app = express();
const PORT = process.env.PORT || 3000;
const POST_SCRAPER_ACTOR = 'apify/instagram-post-scraper';
const COMMENT_SCRAPER_ACTOR = 'apify/instagram-comment-scraper';
const COMMENT_RESULTS_LIMIT = Number(process.env.COMMENT_RESULTS_LIMIT || 10000);

// .env 파일에서 API 토큰을 안전하게 불러옵니다.
const APIFY_TOKEN = process.env.APIFY_API_TOKEN;
if (!APIFY_TOKEN) {
    throw new Error("APIFY_API_TOKEN이 .env 파일에 설정되지 않았습니다.");
}
const apifyClient = new ApifyClient({ token: APIFY_TOKEN });

// 3. 미들웨어 설정
// public 폴더의 정적 파일들을 제공합니다.
app.use(express.static(path.join(__dirname, 'public')));
// 클라이언트가 보내는 JSON 형식의 요청 본문을 파싱합니다.
app.use(express.json());

// 4. 메인 API 엔드포인트 (POST /api/get-comments)
app.post('/api/get-comments', async (req, res) => {
    // 클라이언트가 보낸 요청 본문에서 instagramUrl을 추출합니다.
    const { instagramUrl } = req.body;
    
    // URL 유효성 검사
    if (!instagramUrl || !instagramUrl.includes('instagram.com')) {
        return res.status(400).json({ error: '올바른 인스타그램 URL을 입력해주세요.' });
    }

    const accountMatch = instagramUrl.match(/instagram\.com\/([a-zA-Z0-9._]+)/i);
    const accountName = accountMatch?.[1]?.replace(/\/$/, '');
    if (!accountName) {
        return res.status(400).json({ error: '인스타그램 계정명을 URL에서 찾지 못했습니다.' });
    }

    console.log(`[시작] ${accountName} 계정의 댓글 추출을 시작합니다.`);

    try {
        // --- 1단계: 게시물 URL 추출 ---
        console.log("1/3: 최신 게시물 URL 추출 중...");
        const postScraperInput = {
            username: [accountName],
            resultsLimit: 30
        };
        const postScraperRun = await apifyClient.actor(POST_SCRAPER_ACTOR).call(postScraperInput);
        const { items: posts } = await apifyClient.dataset(postScraperRun.defaultDatasetId).listItems();
        
        if (posts.length === 0) {
            console.log("게시물을 찾을 수 없습니다.");
            return res.status(404).json({ error: '게시물 URL을 수집하지 못했습니다.' });
        }
        const postUrls = posts.map(item => item.url).filter(Boolean);
        if (postUrls.length === 0) {
            console.log("게시물 데이터에는 URL이 없습니다.");
            return res.status(404).json({ error: '게시물 데이터에서 URL을 찾지 못했습니다.' });
        }
        console.log(`2/3: 게시물 URL ${postUrls.length}개 수집 완료.`);

        // --- 2단계: 댓글 수집 ---
        console.log("3/3: 댓글 수집 중... 시간이 소요될 수 있습니다.");
        const commentScraperInput = { directUrls: postUrls, resultsLimit: COMMENT_RESULTS_LIMIT };
        const commentScraperRun = await apifyClient.actor(COMMENT_SCRAPER_ACTOR).call(commentScraperInput);
        const { items: allCommentsData } = await apifyClient.dataset(commentScraperRun.defaultDatasetId).listItems();
        
        console.log(`[완료] 총 ${allCommentsData.length}개의 댓글을 성공적으로 수집했습니다.`);
        
        // --- 3단계: 성공 응답 전송 ---
        // 수집된 댓글 데이터와 계정 이름을 클라이언트에 JSON 형식으로 전송합니다.
        res.json({ comments: allCommentsData, accountName: accountName });

    } catch (error) {
        console.error('API 처리 중 오류 발생:', error);
        res.status(502).json({ error: `Apify 처리 중 오류가 발생했습니다: ${error.message}` });
    }
});


// 5. 서버 실행
app.listen(PORT, () => {
    console.log(`서버가 http://localhost:${PORT} 에서 실행 중입니다.`);
});
