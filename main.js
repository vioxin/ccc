const ws = new WebSocket(`ws://${window.location.host}`);
const remoteVideo = document.getElementById('remoteVideo');
const statusDiv = document.getElementById('status');

let peerConnection;
let dataChannel;
let isHost = false;

// STUNサーバー（NAT越え用）
const config = {
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
};

// WebSocketでメッセージを受信したときの処理
ws.onmessage = async (event) => {
    const message = JSON.parse(event.data);

    if (message.offer) {
        if (isHost) return; // ホストはOfferを受け取らない
        await handleOffer(message.offer);
    } else if (message.answer) {
        await peerConnection.setRemoteDescription(new RTCSessionDescription(message.answer));
    } else if (message.iceCandidate) {
        try {
            await peerConnection.addIceCandidate(message.iceCandidate);
        } catch (e) {
            console.error('Error adding received ice candidate', e);
        }
    }
};

// ---------------------------
// ホスト側の処理（画面共有）
// ---------------------------
document.getElementById('hostBtn').onclick = async () => {
    isHost = true;
    statusDiv.innerText = "ホストとして起動中... ビューワーを待っています";
    
    peerConnection = new RTCPeerConnection(config);

    // ICE候補の送信
    peerConnection.onicecandidate = (event) => {
        if (event.candidate) {
            ws.send(JSON.stringify({ iceCandidate: event.candidate }));
        }
    };

    // 操作信号を受け取るためのDataChannel受信設定
    peerConnection.ondatachannel = (event) => {
        const receiveChannel = event.channel;
        receiveChannel.onmessage = (e) => {
            console.log("リモート操作を受信:", e.data);
            // ※ここで本来はロボットライブラリ等を使ってOSのマウスを動かす
        };
    };

    // 画面キャプチャの取得
    try {
        const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
        remoteVideo.srcObject = stream; // 自分の画面も確認用に表示
        stream.getTracks().forEach(track => peerConnection.addTrack(track, stream));
    } catch (err) {
        console.error("画面キャプチャエラー:", err);
        statusDiv.innerText = "画面共有がキャンセルされました。";
    }
};

// ---------------------------
// ビューワー側の処理（接続＆操作）
// ---------------------------
document.getElementById('viewerBtn').onclick = async () => {
    isHost = false;
    statusDiv.innerText = "ホストに接続中...";

    peerConnection = new RTCPeerConnection(config);

    // 操作信号を送るためのDataChannelを作成
    dataChannel = peerConnection.createDataChannel('control');
    dataChannel.onopen = () => console.log('Data channel opened!');

    // 映像ストリームの受信
    peerConnection.ontrack = (event) => {
        remoteVideo.srcObject = event.streams[0];
        statusDiv.innerText = "接続完了！画面を受信しています。";
    };

    // ICE候補の送信
    peerConnection.onicecandidate = (event) => {
        if (event.candidate) {
            ws.send(JSON.stringify({ iceCandidate: event.candidate }));
        }
    };

    // Offerを作成して送信
    const offer = await peerConnection.createOffer();
    await peerConnection.setLocalDescription(offer);
    ws.send(JSON.stringify({ offer: offer }));
};

// Offerを受け取ってAnswerを返す処理（ビューワー用）
async function handleOffer(offer) {
    peerConnection.setRemoteDescription(new RTCSessionDescription(offer));
    const answer = await peerConnection.createAnswer();
    await peerConnection.setLocalDescription(answer);
    ws.send(JSON.stringify({ answer: answer }));
}

// ---------------------------
// マウスイベントの送信 (ビューワーからホストへ)
// ---------------------------
remoteVideo.addEventListener('mousemove', (e) => {
    if (!isHost && dataChannel && dataChannel.readyState === 'open') {
        const rect = remoteVideo.getBoundingClientRect();
        
        // CSSでの縮小表示を加味した正確な相対座標の計算
        const x = (e.clientX - rect.left) / rect.width;
        const y = (e.clientY - rect.top) / rect.height;

        // 範囲外の誤動作を防ぐ
        if(x >= 0 && x <= 1 && y >= 0 && y <= 1) {
            dataChannel.send(JSON.stringify({ type: 'mousemove', x: x, y: y }));
        }
    }
});

remoteVideo.addEventListener('click', (e) => {
    if (!isHost && dataChannel && dataChannel.readyState === 'open') {
        dataChannel.send(JSON.stringify({ type: 'click' }));
    }
});
